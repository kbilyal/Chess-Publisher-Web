// workers/hub-api/src/security.js
var MAX_AUTH_BYTES = 16 * 1024;
var MAX_ARBITER_BYTES = 16 * 1024;
var MAX_CREATE_BYTES = 32 * 1024;
var MAX_SNAPSHOT_BYTES = 2 * 1024 * 1024;
var MAX_CLOUD_SNAPSHOT_BYTES = 4 * 1024 * 1024;
var MAX_REGULATIONS_FILE_BYTES = 20 * 1024 * 1024;
var PRODUCTION_ORIGINS = /* @__PURE__ */ new Set([
  "https://chess-publisher.org",
  "https://www.chess-publisher.org",
  "https://web.chess-publisher.org"
]);
var MUTATING_METHODS = /* @__PURE__ */ new Set(["POST", "PUT", "DELETE", "PATCH"]);
var MAX_RATE_BUCKETS = 2e3;
var authRateBuckets = /* @__PURE__ */ new Map();
var HttpError = class extends Error {
  constructor(status, code, message, options = {}) {
    super(message || code);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
    if (options.retryAfter != null) {
      this.retryAfter = Number(options.retryAfter);
    }
  }
};
function isLocalhostOrigin(origin) {
  const match = /^http:\/\/(?:localhost|127\.0\.0\.1):(\d{1,5})$/.exec(String(origin || ""));
  if (!match) return false;
  const port = Number(match[1]);
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}
function isAllowedCorsOrigin(origin, env) {
  if (!origin || typeof origin !== "string") return false;
  const trimmed = origin.trim();
  if (PRODUCTION_ORIGINS.has(trimmed)) return true;
  const extra = String(env?.EXTRA_ALLOWED_ORIGINS || "").trim();
  if (extra) {
    for (const candidate of extra.split(",")) {
      if (candidate.trim() === trimmed) return true;
    }
  }
  if (String(env?.ALLOW_LOCALHOST_ORIGIN || "") === "1" && isLocalhostOrigin(trimmed)) {
    return true;
  }
  return false;
}
function hasSessionCookie(request) {
  const cookie = String(request.headers.get("Cookie") || "");
  return /(?:^|;\s*)cp_session=/.test(cookie);
}
function hasBearerAuthorization(request) {
  return /^Bearer\s+\S+/i.test(String(request.headers.get("Authorization") || "").trim());
}
function enforceOriginPolicy(request, env) {
  const method = String(request.method || "GET").toUpperCase();
  if (!MUTATING_METHODS.has(method)) return;
  const origin = request.headers.get("Origin");
  if (origin !== null && origin !== "") {
    if (!isAllowedCorsOrigin(origin, env)) {
      throw new HttpError(403, "origin_not_allowed", "Request origin is not allowed.");
    }
  }
  const secFetchSite = String(request.headers.get("Sec-Fetch-Site") || "").trim().toLowerCase();
  const cookieAuth = hasSessionCookie(request) && !hasBearerAuthorization(request);
  const url = new URL(request.url);
  const isAuthEndpoint = url.pathname.startsWith("/api/auth/");
  if (cookieAuth || isAuthEndpoint) {
    if (secFetchSite === "cross-site") {
      throw new HttpError(403, "csrf_cross_site_blocked", "Cross-site state-changing requests are not allowed.");
    }
    if (cookieAuth && (!origin || !isAllowedCorsOrigin(origin, env))) {
      throw new HttpError(403, "csrf_origin_required", "A valid Origin header is required for cookie-authenticated writes.");
    }
  }
}
function buildCorsHeaders(request, env, { publicCacheable = false, extra = {} } = {}) {
  const headers = new Headers(extra);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  if (publicCacheable) {
    headers.set("Access-Control-Allow-Origin", "*");
    return headers;
  }
  const origin = request.headers.get("Origin");
  if (origin && isAllowedCorsOrigin(origin, env)) {
    headers.set("Access-Control-Allow-Origin", origin.trim());
    headers.set("Access-Control-Allow-Credentials", "true");
    headers.set("Access-Control-Expose-Headers", "Retry-After, Server-Timing");
    headers.set("Vary", "Origin");
  }
  return headers;
}
function buildPreflightResponse(request, env) {
  const origin = request.headers.get("Origin");
  if (origin && !isAllowedCorsOrigin(origin, env)) {
    return new Response(null, {
      status: 403,
      headers: {
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store"
      }
    });
  }
  const headers = buildCorsHeaders(request, env, {
    publicCacheable: false,
    extra: {
      "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type,Authorization,X-Beta-Key,X-Organizer-Token,X-Expected-Organizer,X-Expected-Revision,X-Confirm-Delete,X-Client-Version,X-File-Name",
      "Access-Control-Max-Age": "86400"
    }
  });
  return new Response(null, { status: 204, headers });
}
async function readBytesStreamed(request, maxBytes) {
  const declaredRaw = request.headers.get("Content-Length");
  if (declaredRaw !== null) {
    const declared = Number(declaredRaw);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new HttpError(413, "request_too_large", "Request is too large.");
    }
  }
  if (!request.body) {
    return new Uint8Array(0);
  }
  const reader = request.body.getReader();
  const chunks = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        try {
          await reader.cancel();
        } catch {
        }
        throw new HttpError(413, "request_too_large", "Request is too large.");
      }
      chunks.push(value);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
    }
  }
  const out = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}
async function readJsonStreamed(request, maxBytes, { requireObject = false } = {}) {
  const contentType = String(request.headers.get("Content-Type") || "").toLowerCase();
  if (!contentType.includes("application/json")) {
    throw new HttpError(415, "json_required", "Content-Type application/json is required.");
  }
  const bytes = await readBytesStreamed(request, maxBytes);
  let parsed;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new HttpError(400, "invalid_json", "Invalid JSON body.");
  }
  if (requireObject && (!parsed || typeof parsed !== "object" || Array.isArray(parsed))) {
    throw new HttpError(400, "invalid_json", "JSON object body is required.");
  }
  return parsed;
}
function clientIpFromRequest(request) {
  const cfIp = String(request.headers.get("CF-Connecting-IP") || "").trim();
  if (cfIp) return cfIp;
  const xff = String(request.headers.get("X-Forwarded-For") || "").split(",")[0].trim();
  return xff || "unknown";
}
function enforceAuthRateLimit(request, _env, bucket = "auth_google", { limit = 10, windowMs = 6e4, nowMs = Date.now() } = {}) {
  const ip = clientIpFromRequest(request);
  const key = `${bucket}:${ip}`;
  const cutoff = nowMs - windowMs;
  if (authRateBuckets.size >= MAX_RATE_BUCKETS) {
    for (const [entryKey, timestamps] of authRateBuckets) {
      const fresh = timestamps.filter((ts) => ts > cutoff);
      if (fresh.length === 0) authRateBuckets.delete(entryKey);
      else authRateBuckets.set(entryKey, fresh);
    }
    if (authRateBuckets.size >= MAX_RATE_BUCKETS) {
      const oldestKey = authRateBuckets.keys().next().value;
      if (oldestKey !== void 0) authRateBuckets.delete(oldestKey);
    }
  }
  const existing = (authRateBuckets.get(key) || []).filter((ts) => ts > cutoff);
  if (existing.length >= limit) {
    const oldest = existing[0] ?? nowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1e3));
    authRateBuckets.set(key, existing);
    throw new HttpError(
      429,
      "rate_limited",
      "Too many authentication attempts. Please wait a moment and try again.",
      { retryAfter: retryAfterSeconds }
    );
  }
  existing.push(nowMs);
  authRateBuckets.set(key, existing);
}

// workers/hub-api/src/cache.js
var PUBLIC_LIST_CACHE_CONTROL = "public, max-age=30, s-maxage=60, stale-while-revalidate=300";
var PUBLIC_DETAIL_CACHE_CONTROL = "public, max-age=30, s-maxage=60, stale-while-revalidate=300";
var PUBLIC_FILE_CACHE_CONTROL = "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400";
var PRIVATE_NO_STORE = "private, no-store";
function etagMatches(request, etag) {
  if (!etag) return false;
  const header = String(request.headers.get("If-None-Match") || "").trim();
  if (!header) return false;
  if (header === "*") return true;
  const normalize = (value) => String(value || "").trim().replace(/^W\//i, "");
  const target = normalize(etag);
  return header.split(",").map(normalize).some((candidate) => candidate === target);
}
function canonicalCacheRequest(request) {
  const url = new URL(request.url);
  if (url.search) {
    const params = new URLSearchParams(url.search);
    const entries = [...params.entries()].sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
    url.search = new URLSearchParams(entries).toString();
  }
  return new Request(url.toString(), { method: "GET" });
}
function getEdgeCache() {
  return typeof caches !== "undefined" && caches?.default ? caches.default : null;
}
function buildNotModifiedResponse(request, env, { cacheControl, etag }) {
  const headers = buildCorsHeaders(request, env, {
    publicCacheable: true,
    extra: {
      "Cache-Control": cacheControl,
      ...etag ? { ETag: etag } : {}
    }
  });
  return new Response(null, { status: 304, headers });
}
async function withPublicEdgeCache(request, env, ctx, producer) {
  const cache = getEdgeCache();
  const cacheKey = cache ? canonicalCacheRequest(request) : null;
  if (cache && cacheKey) {
    const cached = await cache.match(cacheKey);
    if (cached) {
      const etag = cached.headers.get("ETag");
      if (etag && etagMatches(request, etag)) {
        return buildNotModifiedResponse(request, env, {
          cacheControl: cached.headers.get("Cache-Control") || PUBLIC_DETAIL_CACHE_CONTROL,
          etag
        });
      }
      return cached;
    }
  }
  const response = await producer();
  const cc = String(response?.headers?.get("Cache-Control") || "");
  if (cache && cacheKey && response.status === 200 && cc.includes("public")) {
    const putPromise = cache.put(cacheKey, response.clone()).catch(() => {
    });
    if (ctx && typeof ctx.waitUntil === "function") {
      ctx.waitUntil(putPromise);
    } else {
      await putPromise;
    }
  }
  return response;
}
async function purgePublicTournamentCache(requestUrl, tournamentRow, ctx) {
  const cache = getEdgeCache();
  if (!cache || !requestUrl) return;
  const base = new URL(requestUrl);
  const paths = ["/api/v1/public/tournaments"];
  if (tournamentRow?.id) {
    paths.push(`/api/v1/public/tournaments/${encodeURIComponent(String(tournamentRow.id))}`);
  }
  if (tournamentRow?.public_slug) {
    paths.push(`/api/v1/public/tournaments/${encodeURIComponent(String(tournamentRow.public_slug))}`);
  }
  const purgeAll = Promise.all(
    paths.map((path) => {
      const target = new URL(path, base.origin).toString();
      return cache.delete(new Request(target, { method: "GET" })).catch(() => false);
    })
  );
  if (ctx && typeof ctx.waitUntil === "function") {
    ctx.waitUntil(purgeAll);
  } else {
    await purgeAll;
  }
}

// workers/hub-api/src/auth.js
var SESSION_COOKIE_NAME = "cp_session";
var DEFAULT_SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
var BRIDGE_TOKEN_PREFIX = "cp_sess_";
var BRIDGE_TOKEN_TTL_SECONDS = 15 * 60;
var GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";
var GOOGLE_ISSUERS = /* @__PURE__ */ new Set(["https://accounts.google.com", "accounts.google.com"]);
var JWKS_FORCE_REFRESH_COOLDOWN_MS = 3e4;
var jwksCache = { keysByKid: /* @__PURE__ */ new Map(), expiresAt: 0 };
var lastJwksForceRefreshAt = 0;
var authSchemaReady = false;
function base64UrlEncode(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  for (let i = 0; i < arr.length; i += 32768) {
    binary += String.fromCharCode(...arr.subarray(i, i + 32768));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function base64UrlDecode(str) {
  if (typeof str !== "string" || !/^[A-Za-z0-9_-]+$/.test(str)) {
    throw new HttpError(401, "invalid_token", "Malformed token encoding.");
  }
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
  let binary;
  try {
    binary = atob(padded);
  } catch {
    throw new HttpError(401, "invalid_token", "Malformed token encoding.");
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
function decodeJwtJsonPart(part) {
  try {
    return JSON.parse(new TextDecoder().decode(base64UrlDecode(part)));
  } catch {
    throw new HttpError(401, "invalid_token", "Malformed token payload.");
  }
}
function timingSafeEqualStr(a, b) {
  const left = new TextEncoder().encode(String(a ?? ""));
  const right = new TextEncoder().encode(String(b ?? ""));
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) {
    diff |= left[i] ^ right[i];
  }
  return diff === 0;
}
function parseMaxAgeSeconds(cacheControlHeader) {
  const match = /max-age=(\d+)/i.exec(String(cacheControlHeader || ""));
  if (!match) return 300;
  const seconds = Number(match[1]);
  if (!Number.isFinite(seconds)) return 300;
  return Math.min(3600, Math.max(60, seconds));
}
async function fetchGoogleJwks({ fetchImpl = globalThis.fetch, forceRefresh = false, nowMs = Date.now() } = {}) {
  if (!forceRefresh && jwksCache.keysByKid.size > 0 && nowMs < jwksCache.expiresAt) {
    return jwksCache.keysByKid;
  }
  const edgeCache = typeof caches !== "undefined" && caches?.default ? caches.default : null;
  const cacheReq = edgeCache ? new Request(GOOGLE_JWKS_URL, { method: "GET" }) : null;
  if (!forceRefresh && edgeCache && cacheReq) {
    const cached = await edgeCache.match(cacheReq);
    if (cached) {
      const data = await cached.json().catch(() => null);
      const keys2 = Array.isArray(data?.keys) ? data.keys : [];
      if (keys2.length > 0) {
        const map2 = /* @__PURE__ */ new Map();
        for (const k of keys2) {
          if (k && typeof k.kid === "string" && k.kty === "RSA") map2.set(k.kid, k);
        }
        const ttlMs = parseMaxAgeSeconds(cached.headers.get("Cache-Control")) * 1e3;
        jwksCache = { keysByKid: map2, expiresAt: nowMs + ttlMs };
        return map2;
      }
    }
  }
  if (typeof fetchImpl !== "function") {
    throw new HttpError(503, "auth_unavailable", "Fetch API unavailable for Google JWKS.");
  }
  let response;
  try {
    response = await fetchImpl(GOOGLE_JWKS_URL, {
      headers: { Accept: "application/json" }
    });
  } catch {
    throw new HttpError(503, "google_jwks_unavailable", "Unable to reach Google public keys.");
  }
  if (!response.ok) {
    throw new HttpError(503, "google_jwks_unavailable", "Google public keys returned an error.");
  }
  const rawText = await response.text();
  let jwks;
  try {
    jwks = JSON.parse(rawText);
  } catch {
    throw new HttpError(503, "google_jwks_invalid", "Google public keys response was invalid.");
  }
  const keys = Array.isArray(jwks?.keys) ? jwks.keys : [];
  const map = /* @__PURE__ */ new Map();
  for (const k of keys) {
    if (k && typeof k.kid === "string" && k.kty === "RSA") {
      map.set(k.kid, k);
    }
  }
  if (map.size === 0) {
    throw new HttpError(503, "google_jwks_invalid", "No valid RSA keys in Google JWKS.");
  }
  const maxAgeSec = parseMaxAgeSeconds(response.headers.get("Cache-Control"));
  jwksCache = { keysByKid: map, expiresAt: nowMs + maxAgeSec * 1e3 };
  if (edgeCache && cacheReq) {
    const toCache = new Response(rawText, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": `public, max-age=${maxAgeSec}`
      }
    });
    await edgeCache.put(cacheReq, toCache).catch(() => {
    });
  }
  return map;
}
async function verifyGoogleIdToken(idToken, env, { fetchImpl = globalThis.fetch, nowMs = Date.now() } = {}) {
  const expectedClientId = String(env?.GOOGLE_CLIENT_ID || "").trim();
  if (!expectedClientId) {
    throw new HttpError(503, "auth_not_configured", "Google Sign-In is not configured on this server.");
  }
  if (typeof idToken !== "string" || idToken.length < 100 || idToken.length > 8192) {
    throw new HttpError(401, "invalid_google_token", "Invalid Google credential.");
  }
  const parts = idToken.split(".");
  if (parts.length !== 3) {
    throw new HttpError(401, "invalid_google_token", "Invalid Google credential format.");
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeJwtJsonPart(headerB64);
  if (!header || header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid) {
    throw new HttpError(401, "invalid_google_token", "Unsupported Google token header.");
  }
  const payload = decodeJwtJsonPart(payloadB64);
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new HttpError(401, "invalid_google_token", "Invalid Google token claims.");
  }
  const nowSec = Math.floor(nowMs / 1e3);
  if (!GOOGLE_ISSUERS.has(String(payload.iss || ""))) {
    throw new HttpError(401, "invalid_google_token", "Invalid Google token issuer.");
  }
  if (!timingSafeEqualStr(String(payload.aud || ""), expectedClientId)) {
    throw new HttpError(401, "invalid_google_token", "Google token audience mismatch.");
  }
  const sub = String(payload.sub || "").trim();
  if (!sub || sub.length > 255) {
    throw new HttpError(401, "invalid_google_token", "Google token missing subject.");
  }
  const exp = Number(payload.exp);
  if (!Number.isFinite(exp) || nowSec > exp + 30) {
    throw new HttpError(401, "google_token_expired", "Google credential has expired.");
  }
  if (payload.nbf !== void 0) {
    const nbf = Number(payload.nbf);
    if (!Number.isFinite(nbf) || nowSec + 30 < nbf) {
      throw new HttpError(401, "invalid_google_token", "Google credential is not yet valid.");
    }
  }
  if (payload.iat !== void 0) {
    const iat = Number(payload.iat);
    if (!Number.isFinite(iat) || iat > nowSec + 300) {
      throw new HttpError(401, "invalid_google_token", "Google credential issue time is invalid.");
    }
  }
  if (payload.email !== void 0 && payload.email_verified !== true) {
    throw new HttpError(401, "google_email_unverified", "Google account email is not verified.");
  }
  let keysByKid = await fetchGoogleJwks({ fetchImpl, forceRefresh: false, nowMs });
  let jwk = keysByKid.get(header.kid);
  if (!jwk && nowMs - lastJwksForceRefreshAt >= JWKS_FORCE_REFRESH_COOLDOWN_MS) {
    lastJwksForceRefreshAt = nowMs;
    keysByKid = await fetchGoogleJwks({ fetchImpl, forceRefresh: true, nowMs });
    jwk = keysByKid.get(header.kid);
  }
  if (!jwk) {
    throw new HttpError(401, "invalid_google_token", "Unknown Google signing key.");
  }
  let cryptoKey;
  try {
    cryptoKey = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"]
    );
  } catch {
    throw new HttpError(401, "invalid_google_token", "Unusable Google signing key.");
  }
  const sigBytes = base64UrlDecode(sigB64);
  const signedBytes = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", cryptoKey, sigBytes, signedBytes);
  if (!valid) {
    throw new HttpError(401, "invalid_google_token", "Google credential signature verification failed.");
  }
  const rawPicture = typeof payload.picture === "string" ? payload.picture.trim() : "";
  const avatarUrl = rawPicture.startsWith("https://") ? rawPicture.slice(0, 512) : null;
  return {
    googleSub: sub,
    email: typeof payload.email === "string" ? payload.email.trim().slice(0, 320) : null,
    name: typeof payload.name === "string" ? payload.name.trim().slice(0, 160) : null,
    avatarUrl
  };
}
async function importSessionHmacKey(env, usages) {
  const secret = String(env?.SESSION_SECRET || "");
  if (secret.length < 32) {
    throw new HttpError(503, "auth_not_configured", "Session signing secret is not configured.");
  }
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    usages
  );
}
function sessionTtlSeconds(env) {
  const configured = Number(env?.SESSION_TTL_SECONDS);
  if (Number.isInteger(configured) && configured >= 300 && configured <= 30 * 24 * 60 * 60) {
    return configured;
  }
  return DEFAULT_SESSION_TTL_SECONDS;
}
async function signSessionJwt(user, env, { nowMs = Date.now() } = {}) {
  const key = await importSessionHmacKey(env, ["sign"]);
  const ttl = sessionTtlSeconds(env);
  const iat = Math.floor(nowMs / 1e3);
  const exp = iat + ttl;
  const headerB64 = base64UrlEncode(new TextEncoder().encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const payload = {
    sub: String(user.id),
    oid: String(user.organizer_id),
    email: user.email ? String(user.email) : "",
    name: user.name ? String(user.name) : "",
    picture: user.avatar_url ? String(user.avatar_url) : "",
    iat,
    exp
  };
  const payloadB64 = base64UrlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const signature = await crypto.subtle.sign("HMAC", key, signingInput);
  return {
    token: `${headerB64}.${payloadB64}.${base64UrlEncode(new Uint8Array(signature))}`,
    maxAgeSeconds: ttl,
    exp
  };
}
async function verifyAuthJwt(token, env, { nowMs = Date.now() } = {}) {
  if (typeof token !== "string" || token.length < 32 || token.length > 4096) {
    throw new HttpError(401, "invalid_session", "Session is missing or invalid.");
  }
  const parts = token.split(".");
  if (parts.length !== 3) {
    throw new HttpError(401, "invalid_session", "Session format is invalid.");
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeJwtJsonPart(headerB64);
  if (!header || header.alg !== "HS256") {
    throw new HttpError(401, "invalid_session", "Unsupported session algorithm.");
  }
  const key = await importSessionHmacKey(env, ["verify"]);
  const sigBytes = base64UrlDecode(sigB64);
  const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const valid = await crypto.subtle.verify("HMAC", key, sigBytes, signingInput);
  if (!valid) {
    throw new HttpError(401, "invalid_session", "Session signature is invalid.");
  }
  const claims = decodeJwtJsonPart(payloadB64);
  const nowSec = Math.floor(nowMs / 1e3);
  if (!claims || typeof claims !== "object" || !claims.sub || !claims.oid || !Number.isFinite(Number(claims.exp)) || nowSec >= Number(claims.exp)) {
    throw new HttpError(401, "session_expired", "Session has expired.");
  }
  return claims;
}
async function verifySessionJwt(token, env, options) {
  const claims = await verifyAuthJwt(token, env, options);
  if (claims.purpose !== void 0) {
    throw new HttpError(401, "invalid_session", "A browser session is required.");
  }
  return claims;
}
async function signBridgeJwt(claims, env, { nowMs = Date.now() } = {}) {
  const key = await importSessionHmacKey(env, ["sign"]);
  const ttl = BRIDGE_TOKEN_TTL_SECONDS;
  const iat = Math.floor(nowMs / 1e3);
  const exp = iat + ttl;
  const headerB64 = base64UrlEncode(new TextEncoder().encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const payload = {
    sub: String(claims.sub),
    oid: String(claims.oid),
    email: claims.email ? String(claims.email) : "",
    name: claims.name ? String(claims.name) : "",
    purpose: "bridge",
    iat,
    exp
  };
  const payloadB64 = base64UrlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const signature = await crypto.subtle.sign("HMAC", key, signingInput);
  return {
    token: `${BRIDGE_TOKEN_PREFIX}${headerB64}.${payloadB64}.${base64UrlEncode(new Uint8Array(signature))}`,
    expiresIn: ttl,
    exp
  };
}
async function verifyBridgeJwt(rawToken, env, { nowMs = Date.now() } = {}) {
  if (typeof rawToken !== "string" || !rawToken.startsWith(BRIDGE_TOKEN_PREFIX)) {
    throw new HttpError(401, "invalid_organizer_token", "Invalid bridge token.");
  }
  const token = rawToken.slice(BRIDGE_TOKEN_PREFIX.length);
  const claims = await verifyAuthJwt(token, env, { nowMs });
  if (claims.purpose !== "bridge") {
    throw new HttpError(401, "invalid_organizer_token", "Invalid bridge token purpose.");
  }
  return claims;
}
function parseCookieHeader(request) {
  const raw = String(request.headers.get("Cookie") || "");
  if (!raw) return {};
  const cookies = {};
  for (const part of raw.split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const name = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (name) cookies[name] = value;
  }
  return cookies;
}
function shouldUseSecureCookie(request, env) {
  try {
    const url = new URL(request.url);
    if (url.protocol === "https:") return true;
    const origin = String(request.headers.get("Origin") || "");
    if (String(env?.ALLOW_LOCALHOST_ORIGIN || "") === "1" && (url.hostname === "localhost" || url.hostname === "127.0.0.1" || isLocalhostOrigin(origin))) {
      return false;
    }
    return true;
  } catch {
    return true;
  }
}
function buildSessionCookie(request, env, jwtValue, maxAgeSeconds) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${jwtValue}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`
  ];
  if (shouldUseSecureCookie(request, env)) parts.push("Secure");
  const domain = String(env?.SESSION_COOKIE_DOMAIN || "").trim();
  if (domain) parts.push(`Domain=${domain}`);
  return parts.join("; ");
}
function buildClearSessionCookie(request, env) {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT"
  ];
  if (shouldUseSecureCookie(request, env)) parts.push("Secure");
  const domain = String(env?.SESSION_COOKIE_DOMAIN || "").trim();
  if (domain) parts.push(`Domain=${domain}`);
  return parts.join("; ");
}
async function ensureAuthSchema(env) {
  if (authSchemaReady) return;
  if (!env?.DB) {
    throw new HttpError(503, "db_unavailable", "Database binding is unavailable.");
  }
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      google_sub TEXT NOT NULL UNIQUE,
      email TEXT,
      name TEXT,
      avatar_url TEXT,
      organizer_id TEXT UNIQUE,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).run();
  await env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_users_email ON users (email)`).run();
  await env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_users_organizer_id ON users (organizer_id)`).run();
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS organizer_binding_activity (organizer_id TEXT PRIMARY KEY)
  `).run();
  for (const [table, indexSql] of [
    ["organizers", "CREATE UNIQUE INDEX IF NOT EXISTS idx_organizers_user_id ON organizers (user_id) WHERE user_id IS NOT NULL"],
    ["tournaments", "CREATE INDEX IF NOT EXISTS idx_tournaments_user_id ON tournaments (user_id, updated_at DESC)"],
    ["cloud_tournaments", "CREATE INDEX IF NOT EXISTS idx_cloud_tournaments_user_id ON cloud_tournaments (user_id, updated_at DESC)"]
  ]) {
    const info = await env.DB.prepare(`PRAGMA table_info(${table})`).all().catch(() => null);
    const cols = Array.isArray(info?.results) ? info.results : [];
    if (cols.length > 0 && !cols.some((col) => col.name === "user_id")) {
      await env.DB.prepare(`ALTER TABLE ${table} ADD COLUMN user_id TEXT`).run();
    }
    if (cols.length > 0) await env.DB.prepare(indexSql).run();
  }
  authSchemaReady = true;
}
async function upsertGoogleUser(env, profile) {
  await ensureAuthSchema(env);
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const existing = await env.DB.prepare(`
    SELECT id, google_sub, email, name, avatar_url, organizer_id, created_at
    FROM users
    WHERE google_sub = ?
    LIMIT 1
  `).bind(profile.googleSub).first();
  if (existing) {
    let organizerId2 = existing.organizer_id;
    if (!organizerId2) {
      organizerId2 = `org_${crypto.randomUUID().replace(/-/g, "")}`;
      const displayName2 = profile.name || profile.email || "Organizer";
      await env.DB.batch([
        env.DB.prepare(`
          INSERT INTO organizers (id, display_name, user_id, created_at)
          VALUES (?, ?, ?, ?)
        `).bind(organizerId2, displayName2, existing.id, now),
        env.DB.prepare(`
          UPDATE users SET organizer_id = ? WHERE id = ?
        `).bind(organizerId2, existing.id)
      ]);
    }
    const nextEmail = profile.email ?? existing.email ?? null;
    const nextName = profile.name ?? existing.name ?? null;
    const nextAvatar = profile.avatarUrl ?? existing.avatar_url ?? null;
    if (nextEmail !== existing.email || nextName !== existing.name || nextAvatar !== existing.avatar_url) {
      await env.DB.prepare(`
        UPDATE users
        SET email = ?, name = ?, avatar_url = ?
        WHERE id = ?
      `).bind(nextEmail, nextName, nextAvatar, existing.id).run();
    }
    return {
      id: existing.id,
      google_sub: existing.google_sub,
      email: nextEmail,
      name: nextName,
      avatar_url: nextAvatar,
      organizer_id: organizerId2,
      created_at: existing.created_at
    };
  }
  const userId = `usr_${crypto.randomUUID().replace(/-/g, "")}`;
  const organizerId = `org_${crypto.randomUUID().replace(/-/g, "")}`;
  const displayName = profile.name || profile.email || "Organizer";
  await env.DB.batch([
    env.DB.prepare(`
      INSERT INTO organizers (id, display_name, user_id, created_at)
      VALUES (?, ?, ?, ?)
    `).bind(organizerId, displayName, userId, now),
    env.DB.prepare(`
      INSERT INTO users (id, google_sub, email, name, avatar_url, organizer_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).bind(userId, profile.googleSub, profile.email, profile.name, profile.avatarUrl, organizerId, now)
  ]);
  return {
    id: userId,
    google_sub: profile.googleSub,
    email: profile.email,
    name: profile.name,
    avatar_url: profile.avatarUrl,
    organizer_id: organizerId,
    created_at: now
  };
}
function publicUserDto(user) {
  return {
    id: user.id,
    email: user.email || null,
    name: user.name || null,
    avatarUrl: user.avatar_url || null,
    organizerId: user.organizer_id
  };
}
async function handleAuthConfig(request, env, json2) {
  return json2(
    request,
    {
      ok: true,
      googleClientId: String(env?.GOOGLE_CLIENT_ID || "").trim() || null
    },
    200,
    { "Cache-Control": "public, max-age=300" }
  );
}
async function handleGoogleAuth(request, env, json2, { fetchImpl = globalThis.fetch, nowMs = Date.now() } = {}) {
  enforceAuthRateLimit(request, env, "auth_google", { limit: 10, windowMs: 6e4, nowMs });
  const body = await readJsonStreamed(request, MAX_AUTH_BYTES, { requireObject: true });
  const idToken = String(body.credential || body.idToken || "").trim();
  const profile = await verifyGoogleIdToken(idToken, env, { fetchImpl, nowMs });
  const user = await upsertGoogleUser(env, profile);
  const { token, maxAgeSeconds } = await signSessionJwt(user, env, { nowMs });
  return json2(
    request,
    {
      ok: true,
      user: publicUserDto(user),
      organizer: {
        id: user.organizer_id,
        displayName: user.name || user.email || "Organizer"
      }
    },
    200,
    {
      "Cache-Control": PRIVATE_NO_STORE,
      "Set-Cookie": buildSessionCookie(request, env, token, maxAgeSeconds)
    }
  );
}
async function handleAuthMe(request, env, json2, { nowMs = Date.now() } = {}) {
  const optional = new URL(request.url).searchParams.get("optional") === "1";
  const cookies = parseCookieHeader(request);
  const sessionToken = cookies[SESSION_COOKIE_NAME];
  if (!sessionToken) {
    if (optional) {
      return json2(
        request,
        { ok: true, authenticated: false, user: null },
        200,
        { "Cache-Control": PRIVATE_NO_STORE }
      );
    }
    return json2(
      request,
      { ok: false, authenticated: false, error: "unauthenticated" },
      401,
      { "Cache-Control": PRIVATE_NO_STORE }
    );
  }
  let claims;
  try {
    claims = await requireCookieSession(request, env, { nowMs });
  } catch (error) {
    if (error.status !== 401) throw error;
    const headers = { "Cache-Control": PRIVATE_NO_STORE };
    if (error.code !== "organizer_session_changed") {
      headers["Set-Cookie"] = buildClearSessionCookie(request, env);
    }
    if (optional) {
      return json2(
        request,
        { ok: true, authenticated: false, user: null, error: error.code || "invalid_session" },
        200,
        headers
      );
    }
    return json2(
      request,
      { ok: false, authenticated: false, error: error.code || "invalid_session" },
      401,
      headers
    );
  }
  return json2(
    request,
    {
      ok: true,
      authenticated: true,
      user: {
        id: claims.sub,
        email: claims.email || null,
        name: claims.name || null,
        avatarUrl: claims.picture || null,
        organizerId: claims.oid
      },
      organizer: {
        id: claims.oid,
        displayName: claims.name || claims.email || "Organizer"
      }
    },
    200,
    { "Cache-Control": PRIVATE_NO_STORE }
  );
}
async function handleLogout(request, env, json2) {
  if (request.headers.has("X-Expected-Organizer") && parseCookieHeader(request)[SESSION_COOKIE_NAME]) {
    await requireCookieSession(request, env);
  }
  return json2(
    request,
    { ok: true },
    200,
    {
      "Cache-Control": PRIVATE_NO_STORE,
      "Set-Cookie": buildClearSessionCookie(request, env)
    }
  );
}
function requireExpectedOrganizer(request, organizerId) {
  const expected = request.headers.get("X-Expected-Organizer");
  if (expected !== null && !timingSafeEqualStr(expected, organizerId)) {
    throw new HttpError(401, "organizer_session_changed", "The organizer session changed. Sign in again.");
  }
}
async function requireCurrentGoogleBinding(request, env, claims, protectWrite = false) {
  requireExpectedOrganizer(request, claims.oid);
  const binding = await env.DB.prepare(`
    SELECT a.organizer_id AS used
    FROM users u JOIN organizers o ON o.id = u.organizer_id AND o.user_id = u.id
    LEFT JOIN organizer_binding_activity a ON a.organizer_id = o.id
    WHERE u.id = ? AND o.id = ? AND o.disabled_at IS NULL
  `).bind(claims.sub, claims.oid).first();
  if (!binding) {
    throw new HttpError(401, "organizer_session_changed", "The organizer session changed. Sign in again.");
  }
  if (protectWrite && !binding.used) {
    const result = await env.DB.prepare(`
      INSERT INTO organizer_binding_activity (organizer_id)
      SELECT o.id FROM organizers o JOIN users u ON u.organizer_id = o.id AND o.user_id = u.id
      WHERE u.id = ? AND o.id = ? AND o.disabled_at IS NULL
      ON CONFLICT(organizer_id) DO UPDATE SET organizer_id = excluded.organizer_id
    `).bind(claims.sub, claims.oid).run();
    if (Number(result.meta?.changes) !== 1) {
      throw new HttpError(401, "organizer_session_changed", "The organizer session changed. Sign in again.");
    }
  }
  return claims;
}
async function requireCookieSession(request, env, { nowMs = Date.now(), protectWrite = false } = {}) {
  const cookies = parseCookieHeader(request);
  const sessionToken = cookies[SESSION_COOKIE_NAME];
  if (!sessionToken) {
    throw new HttpError(401, "session_required", "Google session is required.");
  }
  const claims = await verifySessionJwt(sessionToken, env, { nowMs });
  await ensureAuthSchema(env);
  return requireCurrentGoogleBinding(request, env, claims, protectWrite);
}
async function handleLinkOrganizer(request, env, json2, authenticateOrganizerToken2, ensureCloudSchema2, { nowMs = Date.now() } = {}) {
  enforceAuthRateLimit(request, env, "auth_link", { limit: 5, windowMs: 6e4, nowMs });
  const claims = await requireCookieSession(request, env, { nowMs });
  const body = await readJsonStreamed(request, MAX_AUTH_BYTES, { requireObject: true });
  const organizerToken = String(body.organizerToken || "").trim();
  const legacyOrg = await authenticateOrganizerToken2(env, organizerToken, 401);
  await ensureCloudSchema2(env);
  const targetOrg = await env.DB.prepare(`
    SELECT id, display_name, user_id FROM organizers WHERE id = ? LIMIT 1
  `).bind(legacyOrg.organizer_id).first();
  if (!targetOrg) {
    throw new HttpError(404, "organizer_not_found", "Organizer account not found.");
  }
  if (targetOrg.user_id && !timingSafeEqualStr(targetOrg.user_id, claims.sub)) {
    throw new HttpError(409, "organizer_already_linked", "This organizer token is already linked to another Google account.");
  }
  if (targetOrg.id !== claims.oid) {
    const [rebound] = await env.DB.batch([
      env.DB.prepare(`
        UPDATE users SET organizer_id = ?
        WHERE id = ? AND organizer_id = ?
          AND EXISTS (SELECT 1 FROM organizers o
            WHERE o.id = users.organizer_id AND o.user_id = users.id AND o.disabled_at IS NULL)
          AND EXISTS (SELECT 1 FROM organizers o JOIN organizer_credentials c ON c.organizer_id = o.id
            WHERE o.id = ? AND o.user_id IS NULL AND o.disabled_at IS NULL
              AND c.id = ? AND c.revoked_at IS NULL)
          AND NOT EXISTS (SELECT 1 FROM users other WHERE other.organizer_id = ?)
          AND NOT EXISTS (SELECT 1 FROM organizer_binding_activity WHERE organizer_id = users.organizer_id)
          AND NOT EXISTS (SELECT 1 FROM organizer_credentials WHERE organizer_id = users.organizer_id)
          AND NOT EXISTS (SELECT 1 FROM tournaments WHERE owner_id = users.organizer_id)
          AND NOT EXISTS (SELECT 1 FROM cloud_tournaments WHERE organizer_id = users.organizer_id)
          AND NOT EXISTS (SELECT 1 FROM cloud_settings WHERE organizer_id = users.organizer_id)
          AND NOT EXISTS (SELECT 1 FROM cloud_devices WHERE organizer_id = users.organizer_id)
          AND NOT EXISTS (SELECT 1 FROM tournaments WHERE owner_id = ? AND user_id <> users.id)
          AND NOT EXISTS (SELECT 1 FROM cloud_tournaments WHERE organizer_id = ? AND user_id <> users.id)
      `).bind(targetOrg.id, claims.sub, claims.oid, targetOrg.id, legacyOrg.credential_id, targetOrg.id, targetOrg.id, targetOrg.id),
      env.DB.prepare(`
        UPDATE organizers SET user_id = NULL, disabled_at = ?
        WHERE id = ? AND user_id = ?
          AND EXISTS (SELECT 1 FROM users WHERE id = ? AND organizer_id = ?)
      `).bind(new Date(nowMs).toISOString(), claims.oid, claims.sub, claims.sub, targetOrg.id),
      env.DB.prepare(`
        UPDATE organizers SET user_id = ? WHERE id = ? AND user_id IS NULL
          AND EXISTS (SELECT 1 FROM users WHERE id = ? AND organizer_id = ?)
      `).bind(claims.sub, targetOrg.id, claims.sub, targetOrg.id),
      env.DB.prepare(`
        UPDATE tournaments SET user_id = ? WHERE owner_id = ? AND user_id IS NULL
          AND EXISTS (SELECT 1 FROM users WHERE id = ? AND organizer_id = ?)
      `).bind(claims.sub, targetOrg.id, claims.sub, targetOrg.id),
      env.DB.prepare(`
        UPDATE cloud_tournaments SET user_id = ? WHERE organizer_id = ? AND user_id IS NULL
          AND EXISTS (SELECT 1 FROM users WHERE id = ? AND organizer_id = ?)
      `).bind(claims.sub, targetOrg.id, claims.sub, targetOrg.id)
    ]);
    if (Number(rebound.meta?.changes) !== 1) {
      throw new HttpError(409, "organizer_link_conflict", "Linking requires an unused Google workspace and an unclaimed legacy organizer.");
    }
  }
  const updatedUser = await env.DB.prepare(`
    SELECT id, google_sub, email, name, avatar_url, organizer_id, created_at
    FROM users WHERE id = ? LIMIT 1
  `).bind(claims.sub).first();
  const { token, maxAgeSeconds } = await signSessionJwt(updatedUser, env, { nowMs });
  return json2(
    request,
    {
      ok: true,
      linkedOrganizerId: targetOrg.id,
      user: publicUserDto(updatedUser),
      organizer: {
        id: updatedUser.organizer_id,
        displayName: updatedUser.name || updatedUser.email || targetOrg.display_name || "Organizer"
      }
    },
    200,
    {
      "Cache-Control": PRIVATE_NO_STORE,
      "Set-Cookie": buildSessionCookie(request, env, token, maxAgeSeconds)
    }
  );
}
async function handleListDesktopTokens(request, env, json2, { nowMs = Date.now() } = {}) {
  const claims = await requireCookieSession(request, env, { nowMs });
  const rows = await env.DB.prepare(`
    SELECT id, token_prefix, label, created_at, last_used_at, revoked_at
    FROM organizer_credentials
    WHERE organizer_id = ? AND revoked_at IS NULL
    ORDER BY created_at DESC
    LIMIT 20
  `).bind(claims.oid).all();
  return json2(
    request,
    {
      ok: true,
      tokens: (rows?.results || []).map((row) => ({
        id: row.id,
        prefix: row.token_prefix,
        label: row.label,
        createdAt: row.created_at,
        lastUsedAt: row.last_used_at || null
      }))
    },
    200,
    { "Cache-Control": PRIVATE_NO_STORE }
  );
}
async function handleCreateDesktopToken(request, env, json2, { nowMs = Date.now() } = {}) {
  enforceAuthRateLimit(request, env, "auth_desktop_token", { limit: 10, windowMs: 6e4, nowMs });
  const body = request.body ? await readJsonStreamed(request, MAX_AUTH_BYTES, { requireObject: true }) : {};
  const claims = await requireCookieSession(request, env, { nowMs, protectWrite: true });
  const label = String(body?.label || "Desktop API token").trim().slice(0, 80) || "Desktop API token";
  const randomBytes = new Uint8Array(24);
  crypto.getRandomValues(randomBytes);
  const rawToken = `cp_org_${base64UrlEncode(randomBytes)}`;
  const prefix = rawToken.slice(0, 14);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rawToken));
  const tokenHash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  const credentialId = `cred_${crypto.randomUUID().replace(/-/g, "")}`;
  const now = new Date(nowMs).toISOString();
  await env.DB.prepare(`
    INSERT INTO organizer_credentials (id, organizer_id, token_prefix, token_hash, label, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).bind(credentialId, claims.oid, prefix, tokenHash, label, now).run();
  return json2(
    request,
    {
      ok: true,
      token: rawToken,
      credential: {
        id: credentialId,
        prefix,
        label,
        createdAt: now
      }
    },
    201,
    { "Cache-Control": PRIVATE_NO_STORE }
  );
}
async function handleRevokeDesktopToken(request, env, json2, credentialId, { nowMs = Date.now() } = {}) {
  const claims = await requireCookieSession(request, env, { nowMs });
  const now = new Date(nowMs).toISOString();
  const res = await env.DB.prepare(`
    UPDATE organizer_credentials
    SET revoked_at = ?
    WHERE id = ? AND organizer_id = ? AND revoked_at IS NULL
  `).bind(now, credentialId, claims.oid).run();
  if (Number(res?.meta?.changes || 0) !== 1) {
    throw new HttpError(404, "credential_not_found", "Desktop token was not found.");
  }
  return json2(request, { ok: true, revoked: true }, 200, { "Cache-Control": PRIVATE_NO_STORE });
}
async function handleBridgeToken(request, env, json2, { nowMs = Date.now() } = {}) {
  enforceAuthRateLimit(request, env, "auth_bridge", { limit: 30, windowMs: 6e4, nowMs });
  const claims = await requireCookieSession(request, env, { nowMs });
  const issued = await signBridgeJwt(claims, env, { nowMs });
  return json2(
    request,
    {
      ok: true,
      token: issued.token,
      expiresIn: issued.expiresIn,
      exp: issued.exp
    },
    200,
    { "Cache-Control": PRIVATE_NO_STORE }
  );
}
async function resolveAuthenticatedPrincipal(request, env, authenticateOrganizerToken2, { nowMs = Date.now() } = {}) {
  const protectWrite = request.method !== "GET" && request.method !== "HEAD";
  const authHeader = String(request.headers.get("Authorization") || "").trim();
  const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader);
  if (bearerMatch) {
    const bearer = bearerMatch[1].trim();
    if (bearer.startsWith(BRIDGE_TOKEN_PREFIX)) {
      const claims = await verifyBridgeJwt(bearer, env, { nowMs });
      await ensureAuthSchema(env);
      await requireCurrentGoogleBinding(request, env, claims, protectWrite);
      return {
        authType: "bridge",
        user_id: String(claims.sub),
        organizer_id: String(claims.oid),
        display_name: claims.name || claims.email || "Organizer",
        email: claims.email || null,
        avatar_url: null,
        credential_id: null,
        label: "Google bridge session"
      };
    }
    const row = await authenticateOrganizerToken2(env, bearer, 401);
    requireExpectedOrganizer(request, row.organizer_id);
    return {
      authType: "bearer",
      ...row,
      user_id: row.user_id || null
    };
  }
  const cookies = parseCookieHeader(request);
  const sessionToken = cookies[SESSION_COOKIE_NAME];
  if (sessionToken) {
    const claims = await requireCookieSession(request, env, { nowMs, protectWrite });
    return {
      authType: "session",
      user_id: String(claims.sub),
      organizer_id: String(claims.oid),
      display_name: claims.name || claims.email || "Organizer",
      email: claims.email || null,
      avatar_url: claims.picture || null,
      credential_id: null,
      label: "Google session"
    };
  }
  throw new HttpError(401, "invalid_organizer_token", "Authentication is required.");
}

// workers/hub-api/src/storage/errors.js
var STORAGE_CLASSIFICATIONS = Object.freeze({
  AUTH_FAILURE: "auth_failure",
  PERMISSION_FAILURE: "permission_failure",
  RATE_LIMITED: "rate_limited",
  CAP_EXCEEDED: "cap_exceeded",
  PROVIDER_UNAVAILABLE: "provider_unavailable",
  OBJECT_MISSING: "object_missing",
  OBJECT_CORRUPTED: "object_corrupted",
  UNKNOWN_WRITE_OUTCOME: "unknown_write_outcome",
  REVISION_CONFLICT: "revision_conflict"
});
var StorageError = class extends Error {
  constructor(status, code, message, details = {}) {
    super(message || code);
    this.name = "StorageError";
    this.status = Number(status) || 503;
    this.code = String(code || "storage_error");
    this.provider = details.provider || null;
    this.providerStatus = details.providerStatus ?? null;
    this.providerCode = details.providerCode || null;
    this.classification = details.classification || STORAGE_CLASSIFICATIONS.PROVIDER_UNAVAILABLE;
    this.retryable = Boolean(details.retryable);
    this.retryAfter = details.retryAfter != null ? Number(details.retryAfter) : null;
    this.retryAfterSec = this.retryAfter;
  }
};
function parseRetryAfterSeconds(headerValue, nowMs = Date.now()) {
  if (headerValue == null) return null;
  const raw = String(headerValue).trim();
  if (!raw) return null;
  if (/^\d+(?:\.\d+)?$/.test(raw)) {
    const secs = Math.ceil(Number(raw));
    if (Number.isFinite(secs) && secs >= 0) {
      return Math.max(1, Math.min(300, secs));
    }
    return null;
  }
  const dateMs = Date.parse(raw);
  if (Number.isFinite(dateMs)) {
    const deltaSec = Math.ceil((dateMs - nowMs) / 1e3);
    return Math.max(1, Math.min(300, deltaSec));
  }
  return null;
}
var CAP_CODES = /* @__PURE__ */ new Set([
  "transaction_cap_exceeded",
  "download_cap_exceeded",
  "storage_cap_exceeded",
  "cap_exceeded"
]);
var AUTH_CODES = /* @__PURE__ */ new Set([
  "bad_auth_token",
  "expired_auth_token"
]);
function classifyB2HttpFailure(status, bodyJson, op = "request", retryAfterSec = null) {
  const providerCode = String(bodyJson?.code || "").trim().toLowerCase() || null;
  const baseDetails = {
    provider: "b2",
    providerStatus: Number(status) || 0,
    providerCode
  };
  if (providerCode && CAP_CODES.has(providerCode)) {
    return new StorageError(
      503,
      "b2_cap_exceeded",
      `Backblaze B2 storage cap exceeded (${providerCode}).`,
      {
        ...baseDetails,
        classification: STORAGE_CLASSIFICATIONS.CAP_EXCEEDED,
        retryable: false,
        retryAfter: retryAfterSec ?? 60
      }
    );
  }
  if (status === 401) {
    if (op === "auth" || !providerCode || AUTH_CODES.has(providerCode)) {
      return new StorageError(
        503,
        op === "auth" ? "b2_authorization_failed" : "b2_auth_token_invalid",
        `B2 authorization failed (${status}${providerCode ? `: ${providerCode}` : ""}).`,
        {
          ...baseDetails,
          classification: STORAGE_CLASSIFICATIONS.AUTH_FAILURE,
          retryable: op !== "auth" || Boolean(providerCode && AUTH_CODES.has(providerCode))
        }
      );
    }
    return new StorageError(
      503,
      "b2_permission_denied",
      `B2 application key is not authorized for ${op}.`,
      {
        ...baseDetails,
        classification: STORAGE_CLASSIFICATIONS.PERMISSION_FAILURE,
        retryable: false
      }
    );
  }
  if (status === 403) {
    return new StorageError(
      503,
      "b2_permission_denied",
      `B2 permission denied (${providerCode || "forbidden"}).`,
      {
        ...baseDetails,
        classification: STORAGE_CLASSIFICATIONS.PERMISSION_FAILURE,
        retryable: false
      }
    );
  }
  if (status === 429 || providerCode === "too_many_requests") {
    return new StorageError(
      503,
      "b2_rate_limited",
      "Backblaze B2 rate limit reached. Please retry shortly.",
      {
        ...baseDetails,
        classification: STORAGE_CLASSIFICATIONS.RATE_LIMITED,
        retryable: true,
        retryAfter: retryAfterSec ?? 5
      }
    );
  }
  if (status === 404 || providerCode === "not_found" || providerCode === "file_not_present") {
    return new StorageError(
      404,
      "b2_object_missing",
      "Requested object was not found in B2.",
      {
        ...baseDetails,
        classification: STORAGE_CLASSIFICATIONS.OBJECT_MISSING,
        retryable: false
      }
    );
  }
  const retryable = status === 408 || status === 500 || status === 502 || status === 503 || status === 504 || status === 0;
  const code = op === "auth" ? "b2_authorization_failed" : op === "upload_url" ? "b2_upload_url_failed" : op === "upload" ? "b2_upload_failed" : op === "download" ? "b2_download_failed" : op === "bucket" ? "b2_bucket_check_failed" : "b2_provider_unavailable";
  return new StorageError(
    503,
    code,
    `B2 ${op} failed (${status || "network"}).`,
    {
      ...baseDetails,
      classification: STORAGE_CLASSIFICATIONS.PROVIDER_UNAVAILABLE,
      retryable,
      retryAfter: retryable ? retryAfterSec : null
    }
  );
}
var MAX_RECENT_METRICS = 100;
var recentStorageMetrics = [];
function emitStorageMetric(event) {
  const entry = {
    ts: Number(event?.ts) || Date.now(),
    provider: event?.provider === "r2" || event?.provider === "b2" || event?.provider === "dual" ? event.provider : "unknown",
    op: String(event?.op || "unknown").slice(0, 32),
    classification: String(event?.classification || "ok").slice(0, 32),
    code: event?.code ? String(event.code).slice(0, 48) : null,
    providerStatus: Number.isInteger(event?.providerStatus) ? event.providerStatus : null,
    providerCode: event?.providerCode ? String(event.providerCode).slice(0, 48) : null,
    durationMs: Number.isFinite(Number(event?.durationMs)) ? Math.max(0, Math.round(Number(event.durationMs))) : null,
    attempt: Number.isInteger(event?.attempt) ? event.attempt : null,
    circuitState: event?.circuitState ? String(event.circuitState).slice(0, 16) : null,
    cacheHit: typeof event?.cacheHit === "boolean" ? event.cacheHit : null
  };
  recentStorageMetrics.push(entry);
  if (recentStorageMetrics.length > MAX_RECENT_METRICS) {
    recentStorageMetrics.shift();
  }
  return entry;
}
function getRecentStorageMetrics() {
  return recentStorageMetrics.slice();
}
function resetStorageMetrics() {
  recentStorageMetrics.length = 0;
}

// workers/hub-api/src/storage/circuit-breaker.js
function createCircuitBreaker({
  name = "storage",
  failureThreshold = 4,
  baseCooldownMs = 15e3,
  maxCooldownMs = 6e4,
  capCooldownMs = 6e4,
  now = () => Date.now()
} = {}) {
  let state = "closed";
  let consecutiveFailures = 0;
  let openCount = 0;
  let openUntil = 0;
  let halfOpenInFlight = false;
  let lastErrorCode = null;
  let lastOpenedAt = 0;
  function canExecute() {
    const currentNow = now();
    if (state === "closed") {
      return { allowed: true, state: "closed", isProbe: false, retryAfterSec: null };
    }
    if (state === "open") {
      if (currentNow < openUntil) {
        const retryAfterSec = Math.max(1, Math.ceil((openUntil - currentNow) / 1e3));
        return { allowed: false, state: "open", isProbe: false, retryAfterSec };
      }
      state = "half_open";
      halfOpenInFlight = true;
      return { allowed: true, state: "half_open", isProbe: true, retryAfterSec: null };
    }
    if (halfOpenInFlight) {
      return { allowed: false, state: "half_open", isProbe: false, retryAfterSec: 2 };
    }
    halfOpenInFlight = true;
    return { allowed: true, state: "half_open", isProbe: true, retryAfterSec: null };
  }
  function assertAllowed() {
    const gate = canExecute();
    if (!gate.allowed) {
      throw new StorageError(
        503,
        "storage_circuit_open",
        `Storage provider (${name}) is temporarily cooling down after repeated failures.`,
        {
          provider: name,
          classification: STORAGE_CLASSIFICATIONS.PROVIDER_UNAVAILABLE,
          retryable: true,
          retryAfter: gate.retryAfterSec
        }
      );
    }
    return gate;
  }
  function recordSuccess() {
    state = "closed";
    consecutiveFailures = 0;
    openCount = 0;
    openUntil = 0;
    halfOpenInFlight = false;
    lastErrorCode = null;
  }
  function openFor(ms, code) {
    const currentNow = now();
    state = "open";
    openUntil = currentNow + Math.max(1e3, ms);
    lastOpenedAt = currentNow;
    lastErrorCode = code || lastErrorCode;
    halfOpenInFlight = false;
  }
  function recordFailure(error) {
    halfOpenInFlight = false;
    const classification = error?.classification;
    if (classification === STORAGE_CLASSIFICATIONS.OBJECT_MISSING || classification === STORAGE_CLASSIFICATIONS.REVISION_CONFLICT) {
      return;
    }
    lastErrorCode = error?.code || lastErrorCode;
    if (classification === STORAGE_CLASSIFICATIONS.CAP_EXCEEDED) {
      const retryMs = (Number(error?.retryAfterSec) || 0) * 1e3;
      openCount += 1;
      openFor(Math.max(capCooldownMs, retryMs), error?.code);
      return;
    }
    if (classification === STORAGE_CLASSIFICATIONS.RATE_LIMITED) {
      const retryMs = Math.min(maxCooldownMs, Math.max(2e3, (Number(error?.retryAfterSec) || 5) * 1e3));
      openCount += 1;
      openFor(retryMs, error?.code);
      return;
    }
    if (classification === STORAGE_CLASSIFICATIONS.AUTH_FAILURE || classification === STORAGE_CLASSIFICATIONS.PERMISSION_FAILURE || classification === STORAGE_CLASSIFICATIONS.PROVIDER_UNAVAILABLE || classification === STORAGE_CLASSIFICATIONS.UNKNOWN_WRITE_OUTCOME) {
      if (state === "half_open") {
        openCount += 1;
        const cooldown = Math.min(maxCooldownMs, baseCooldownMs * Math.pow(2, Math.min(4, openCount - 1)));
        openFor(cooldown, error?.code);
        return;
      }
      consecutiveFailures += 1;
      if (consecutiveFailures >= failureThreshold) {
        openCount += 1;
        const cooldown = Math.min(maxCooldownMs, baseCooldownMs * Math.pow(2, Math.min(4, openCount - 1)));
        openFor(cooldown, error?.code);
      }
    }
  }
  function snapshot() {
    const currentNow = now();
    const retryAfterSec = state === "open" && currentNow < openUntil ? Math.max(1, Math.ceil((openUntil - currentNow) / 1e3)) : null;
    return {
      name,
      state,
      consecutiveFailures,
      openCount,
      retryAfterSec,
      lastErrorCode,
      lastOpenedAt: lastOpenedAt || null
    };
  }
  function reset() {
    state = "closed";
    consecutiveFailures = 0;
    openCount = 0;
    openUntil = 0;
    halfOpenInFlight = false;
    lastErrorCode = null;
    lastOpenedAt = 0;
  }
  return {
    canExecute,
    assertAllowed,
    recordSuccess,
    recordFailure,
    snapshot,
    reset
  };
}

// workers/hub-api/src/storage/b2-client.js
var AUTH_CACHE_TTL_MS = 90 * 60 * 1e3;
var UPLOAD_URL_TTL_MS = 30 * 60 * 1e3;
var UPLOAD_POOL_MAX = 4;
var BUCKET_VERIFY_TTL_MS = 60 * 1e3;
var AUTH_TIMEOUT_MS = 8e3;
var UPLOAD_URL_TIMEOUT_MS = 8e3;
var UPLOAD_TIMEOUT_MS = 15e3;
var DOWNLOAD_TIMEOUT_MS = 12e3;
var BUCKET_TIMEOUT_MS = 5e3;
var DELETE_TIMEOUT_MS = 8e3;
var MAX_ATTEMPTS = 3;
var BASE_BACKOFF_MS = 200;
var MAX_BACKOFF_MS = 2500;
function base64Ascii(input) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const bytes = [];
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code > 127) {
      throw new StorageError(503, "invalid_b2_credentials", "B2 credentials contain invalid characters.", {
        provider: "b2",
        classification: STORAGE_CLASSIFICATIONS.AUTH_FAILURE,
        retryable: false
      });
    }
    bytes.push(code);
  }
  let output = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const hasB = i + 1 < bytes.length;
    const hasC = i + 2 < bytes.length;
    const b = hasB ? bytes[i + 1] : 0;
    const c = hasC ? bytes[i + 2] : 0;
    output += alphabet[a >> 2 & 63];
    output += alphabet[(a & 3) << 4 | b >> 4 & 15];
    output += hasB ? alphabet[(b & 15) << 2 | c >> 6 & 3] : "=";
    output += hasC ? alphabet[c & 63] : "=";
  }
  return output;
}
async function digestHex(algorithm, bytes) {
  const result = new Uint8Array(await crypto.subtle.digest(algorithm, bytes));
  return [...result].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
function safeUploadContentType(value) {
  const clean = String(value || "").split(";")[0].trim().toLowerCase();
  if (!clean) return "application/octet-stream";
  if (/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/.test(clean)) return clean;
  return "application/octet-stream";
}
function encodeB2FileName(fileName) {
  return String(fileName || "").split("/").map(encodeURIComponent).join("/");
}
async function readErrorJsonSafe(response) {
  try {
    const text = await response.text();
    if (!text || text.length > 8192) return null;
    return JSON.parse(text);
  } catch {
    return null;
  }
}
function createB2Client(options = {}) {
  const getFetch = () => options.fetchImpl || globalThis.fetch;
  const now = options.now || (() => Date.now());
  const random = options.random || (() => Math.random());
  const sleep = options.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const timeouts = {
    auth: options.authTimeoutMs ?? AUTH_TIMEOUT_MS,
    uploadUrl: options.uploadUrlTimeoutMs ?? UPLOAD_URL_TIMEOUT_MS,
    upload: options.uploadTimeoutMs ?? UPLOAD_TIMEOUT_MS,
    download: options.downloadTimeoutMs ?? DOWNLOAD_TIMEOUT_MS,
    bucket: options.bucketTimeoutMs ?? BUCKET_TIMEOUT_MS,
    delete: options.deleteTimeoutMs ?? DELETE_TIMEOUT_MS
  };
  const maxAttempts = Math.max(1, Number(options.maxAttempts ?? MAX_ATTEMPTS));
  const circuit = createCircuitBreaker({
    name: "b2",
    failureThreshold: options.failureThreshold ?? 3,
    baseCooldownMs: options.baseCooldownMs ?? 15e3,
    maxCooldownMs: options.maxCooldownMs ?? 6e4,
    capCooldownMs: options.capCooldownMs ?? 6e4,
    now
  });
  let authCache = null;
  const authInFlight = /* @__PURE__ */ new Map();
  let uploadUrlPool = [];
  let bucketVerifyCache = null;
  const inFlightReads = /* @__PURE__ */ new Map();
  function computeBackoffMs(attempt, retryAfterSec = null) {
    if (retryAfterSec && retryAfterSec > 0) {
      return Math.min(5e3, retryAfterSec * 1e3);
    }
    const exp = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, Math.max(0, attempt - 1)));
    return Math.max(25, Math.round(exp * (0.5 + 0.5 * random())));
  }
  async function fetchWithDeadline(url, init, timeoutMs, op) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error(`${op}_timeout`)), timeoutMs);
    try {
      const fetchFn = getFetch();
      return await fetchFn(url, { ...init, signal: controller.signal });
    } catch (error) {
      if (error instanceof StorageError) throw error;
      const isAbort = error?.name === "AbortError" || String(error?.message || "").includes("timeout");
      throw new StorageError(
        503,
        isAbort ? `b2_${op}_timeout` : `b2_${op}_network_error`,
        isAbort ? `B2 ${op} timed out after ${timeoutMs}ms.` : `B2 ${op} network error.`,
        {
          provider: "b2",
          providerStatus: 0,
          providerCode: isAbort ? "timeout" : "network_error",
          classification: STORAGE_CLASSIFICATIONS.PROVIDER_UNAVAILABLE,
          retryable: true,
          retryAfter: 2
        }
      );
    } finally {
      clearTimeout(timer);
    }
  }
  function invalidateAuth(expectedToken = null) {
    if (!expectedToken || authCache?.data?.authorizationToken === expectedToken) {
      authCache = null;
      uploadUrlPool = [];
    }
  }
  async function authorize(env, force = false) {
    const keyId = String(env?.B2_KEY_ID || "").trim();
    const applicationKey = String(env?.B2_APPLICATION_KEY || "").trim();
    if (!keyId || !applicationKey) {
      throw new StorageError(503, "b2_not_configured", "B2 credentials are not configured.", {
        provider: "b2",
        classification: STORAGE_CLASSIFICATIONS.AUTH_FAILURE,
        retryable: false
      });
    }
    const t = now();
    if (!force && authCache && authCache.keyId === keyId && authCache.expiresAt > t) {
      emitStorageMetric({ provider: "b2", op: "auth", classification: "ok", durationMs: 0, cacheHit: true, circuitState: circuit.snapshot().state });
      return authCache.data;
    }
    if (authInFlight.has(keyId)) {
      return authInFlight.get(keyId);
    }
    const promise = (async () => {
      const started = now();
      let lastError = null;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const gate = circuit.assertAllowed();
        try {
          const response = await fetchWithDeadline(
            "https://api.backblazeb2.com/b2api/v4/b2_authorize_account",
            {
              method: "GET",
              headers: {
                Authorization: `Basic ${base64Ascii(`${keyId}:${applicationKey}`)}`,
                Accept: "application/json"
              },
              cache: "no-store"
            },
            timeouts.auth,
            "auth"
          );
          if (!response.ok) {
            const retryAfterSec = parseRetryAfterSeconds(response.headers?.get("Retry-After"), now());
            const bodyJson = await readErrorJsonSafe(response);
            throw classifyB2HttpFailure(response.status, bodyJson, "auth", retryAfterSec);
          }
          const data = await response.json();
          authCache = {
            keyId,
            data,
            expiresAt: now() + AUTH_CACHE_TTL_MS
          };
          uploadUrlPool = [];
          circuit.recordSuccess();
          emitStorageMetric({
            provider: "b2",
            op: "auth",
            classification: "ok",
            durationMs: now() - started,
            attempt,
            cacheHit: false,
            circuitState: gate.state
          });
          return data;
        } catch (error) {
          lastError = error instanceof StorageError ? error : classifyB2HttpFailure(0, null, "auth");
          circuit.recordFailure(lastError);
          emitStorageMetric({
            provider: "b2",
            op: "auth",
            classification: lastError.classification,
            code: lastError.code,
            providerStatus: lastError.providerStatus,
            providerCode: lastError.providerCode,
            durationMs: now() - started,
            attempt,
            circuitState: circuit.snapshot().state
          });
          if (!lastError.retryable || attempt >= maxAttempts) {
            authCache = null;
            throw lastError;
          }
          await sleep(computeBackoffMs(attempt, lastError.retryAfterSec));
        }
      }
      throw lastError;
    })();
    authInFlight.set(keyId, promise);
    try {
      return await promise;
    } finally {
      authInFlight.delete(keyId);
    }
  }
  function checkoutUploadUrl(bucketId, apiUrl, authToken) {
    const t = now();
    const freshPool = [];
    let chosen = null;
    for (const slot of uploadUrlPool) {
      if (slot.expiresAt <= t) continue;
      if (!chosen && slot.bucketId === bucketId && slot.apiUrl === apiUrl && slot.authToken === authToken) {
        chosen = slot;
      } else {
        freshPool.push(slot);
      }
    }
    uploadUrlPool = freshPool;
    return chosen;
  }
  function returnUploadUrl(slot) {
    if (!slot || slot.expiresAt <= now()) return;
    if (uploadUrlPool.length < UPLOAD_POOL_MAX) {
      uploadUrlPool.push(slot);
    }
  }
  async function acquireUploadUrl(env, bucketId, forceAuth = false) {
    const auth = await authorize(env, forceAuth);
    const storageApi = auth?.apiInfo?.storageApi;
    const capabilities = storageApi?.allowed?.capabilities || [];
    if (!storageApi?.apiUrl || !auth?.authorizationToken || !bucketId) {
      throw new StorageError(503, "b2_upload_unavailable", "B2 upload configuration is incomplete.", {
        provider: "b2",
        classification: STORAGE_CLASSIFICATIONS.AUTH_FAILURE,
        retryable: false
      });
    }
    if (!capabilities.includes("writeFiles")) {
      throw new StorageError(503, "b2_write_not_allowed", "The B2 application key cannot write files.", {
        provider: "b2",
        classification: STORAGE_CLASSIFICATIONS.PERMISSION_FAILURE,
        retryable: false
      });
    }
    const pooled = !forceAuth ? checkoutUploadUrl(bucketId, storageApi.apiUrl, auth.authorizationToken) : null;
    if (pooled) {
      return { slot: pooled, auth, fromPool: true };
    }
    const gate = circuit.assertAllowed();
    const started = now();
    const response = await fetchWithDeadline(
      `${storageApi.apiUrl}/b2api/v4/b2_get_upload_url`,
      {
        method: "POST",
        headers: {
          Authorization: auth.authorizationToken,
          "Content-Type": "application/json",
          Accept: "application/json"
        },
        body: JSON.stringify({ bucketId }),
        cache: "no-store"
      },
      timeouts.uploadUrl,
      "upload_url"
    );
    if (!response.ok) {
      const retryAfterSec = parseRetryAfterSeconds(response.headers?.get("Retry-After"), now());
      const bodyJson = await readErrorJsonSafe(response);
      const err = classifyB2HttpFailure(response.status, bodyJson, "upload_url", retryAfterSec);
      if (response.status === 401) invalidateAuth(auth.authorizationToken);
      circuit.recordFailure(err);
      emitStorageMetric({
        provider: "b2",
        op: "upload_url",
        classification: err.classification,
        code: err.code,
        providerStatus: err.providerStatus,
        providerCode: err.providerCode,
        durationMs: now() - started,
        circuitState: gate.state
      });
      throw err;
    }
    const uploadInfo = await response.json();
    if (!uploadInfo?.uploadUrl || !uploadInfo?.authorizationToken) {
      const err = classifyB2HttpFailure(503, null, "upload_url");
      circuit.recordFailure(err);
      throw err;
    }
    circuit.recordSuccess();
    emitStorageMetric({
      provider: "b2",
      op: "upload_url",
      classification: "ok",
      durationMs: now() - started,
      cacheHit: false,
      circuitState: gate.state
    });
    return {
      slot: {
        bucketId,
        apiUrl: storageApi.apiUrl,
        authToken: auth.authorizationToken,
        uploadUrl: uploadInfo.uploadUrl,
        authorizationToken: uploadInfo.authorizationToken,
        expiresAt: now() + UPLOAD_URL_TTL_MS
      },
      auth,
      fromPool: false
    };
  }
  async function downloadBytesOnce(env, fileName) {
    const bucketName = String(env?.B2_BUCKET || "").trim();
    let lastError = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const auth = await authorize(env, attempt > 1 && lastError?.providerStatus === 401);
      const storageApi = auth?.apiInfo?.storageApi;
      if (!storageApi?.downloadUrl || !auth?.authorizationToken || !bucketName) {
        throw new StorageError(503, "b2_download_unavailable", "B2 download configuration is incomplete.", {
          provider: "b2",
          classification: STORAGE_CLASSIFICATIONS.AUTH_FAILURE,
          retryable: false
        });
      }
      const gate = circuit.assertAllowed();
      const started = now();
      const url = `${storageApi.downloadUrl}/file/${encodeURIComponent(bucketName)}/${encodeB2FileName(fileName)}`;
      try {
        const response = await fetchWithDeadline(
          url,
          {
            method: "GET",
            headers: {
              Authorization: auth.authorizationToken,
              Accept: "*/*"
            },
            cache: "no-store"
          },
          timeouts.download,
          "download"
        );
        if (response.status === 404) {
          circuit.recordSuccess();
          emitStorageMetric({
            provider: "b2",
            op: "download",
            classification: "object_missing",
            providerStatus: 404,
            durationMs: now() - started,
            attempt,
            circuitState: gate.state
          });
          return null;
        }
        if (!response.ok) {
          const retryAfterSec = parseRetryAfterSeconds(response.headers?.get("Retry-After"), now());
          const bodyJson = await readErrorJsonSafe(response);
          const err = classifyB2HttpFailure(response.status, bodyJson, "download", retryAfterSec);
          if (response.status === 401) invalidateAuth(auth.authorizationToken);
          throw err;
        }
        const bytes = new Uint8Array(await response.arrayBuffer());
        const contentType = response.headers?.get("Content-Type") || "application/octet-stream";
        circuit.recordSuccess();
        emitStorageMetric({
          provider: "b2",
          op: "download",
          classification: "ok",
          providerStatus: 200,
          durationMs: now() - started,
          attempt,
          circuitState: gate.state
        });
        return { bytes, contentType };
      } catch (error) {
        lastError = error instanceof StorageError ? error : classifyB2HttpFailure(0, null, "download");
        circuit.recordFailure(lastError);
        emitStorageMetric({
          provider: "b2",
          op: "download",
          classification: lastError.classification,
          code: lastError.code,
          providerStatus: lastError.providerStatus,
          providerCode: lastError.providerCode,
          durationMs: now() - started,
          attempt,
          circuitState: circuit.snapshot().state
        });
        if (!lastError.retryable || attempt >= maxAttempts) {
          throw lastError;
        }
        await sleep(computeBackoffMs(attempt, lastError.retryAfterSec));
      }
    }
    throw lastError;
  }
  async function downloadBytes(env, fileName) {
    const bucketName = String(env?.B2_BUCKET || "").trim();
    const coalesceKey = `${bucketName}::${fileName}`;
    if (inFlightReads.has(coalesceKey)) {
      const shared = await inFlightReads.get(coalesceKey);
      return shared ? { bytes: new Uint8Array(shared.bytes), contentType: shared.contentType } : null;
    }
    const promise = downloadBytesOnce(env, fileName);
    inFlightReads.set(coalesceKey, promise);
    try {
      const result = await promise;
      return result ? { bytes: new Uint8Array(result.bytes), contentType: result.contentType } : null;
    } finally {
      inFlightReads.delete(coalesceKey);
    }
  }
  async function downloadRaw(env, fileName) {
    const loaded = await downloadBytes(env, fileName);
    if (!loaded) return null;
    return new Response(loaded.bytes, {
      status: 200,
      headers: { "Content-Type": loaded.contentType }
    });
  }
  async function downloadJson(env, fileName) {
    const loaded = await downloadBytes(env, fileName);
    if (!loaded) return null;
    try {
      return JSON.parse(new TextDecoder().decode(loaded.bytes));
    } catch {
      throw new StorageError(502, "invalid_stored_snapshot", "Stored B2 snapshot is not valid JSON.", {
        provider: "b2",
        classification: STORAGE_CLASSIFICATIONS.OBJECT_CORRUPTED,
        retryable: false
      });
    }
  }
  async function reconcileLostWrite(env, fileName, expectedSha256) {
    if (!expectedSha256) return null;
    try {
      const existing = await downloadBytesOnce(env, fileName);
      if (!existing) return null;
      const actualSha256 = await digestHex("SHA-256", existing.bytes);
      if (actualSha256 === expectedSha256) {
        return { fileName, reconciled: true, sha256: actualSha256 };
      }
      throw new StorageError(
        503,
        "b2_upload_checksum_conflict",
        "Stored B2 object checksum does not match expected upload.",
        {
          provider: "b2",
          classification: STORAGE_CLASSIFICATIONS.OBJECT_CORRUPTED,
          retryable: false
        }
      );
    } catch (error) {
      if (error instanceof StorageError && error.classification === STORAGE_CLASSIFICATIONS.OBJECT_CORRUPTED) {
        throw error;
      }
      return null;
    }
  }
  async function uploadBytes(env, fileName, bytes, contentType = "application/octet-stream", uploadOpts = {}) {
    const bucketId = String(env?.B2_BUCKET_ID || "").trim();
    const payload = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const sha1Hex = await digestHex("SHA-1", payload);
    const expectedSha256 = typeof uploadOpts?.expectedSha256 === "string" ? uploadOpts.expectedSha256 : null;
    const encodedName = encodeURIComponent(fileName);
    const safeType = safeUploadContentType(contentType);
    let lastError = null;
    let sawAmbiguousOutcome = false;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      let slot = null;
      let forceAuth = attempt > 1 && lastError?.providerStatus === 401;
      const started = now();
      try {
        const acquired = await acquireUploadUrl(env, bucketId, forceAuth);
        slot = acquired.slot;
        const gate = circuit.assertAllowed();
        const response = await fetchWithDeadline(
          slot.uploadUrl,
          {
            method: "POST",
            headers: {
              Authorization: slot.authorizationToken,
              "X-Bz-File-Name": encodedName,
              "Content-Type": safeType,
              "X-Bz-Content-Sha1": sha1Hex
            },
            body: payload,
            cache: "no-store"
          },
          timeouts.upload,
          "upload"
        );
        if (!response.ok) {
          const retryAfterSec = parseRetryAfterSeconds(response.headers?.get("Retry-After"), now());
          const bodyJson = await readErrorJsonSafe(response);
          const err = classifyB2HttpFailure(response.status, bodyJson, "upload", retryAfterSec);
          slot = null;
          if (response.status === 401) invalidateAuth(acquired.auth.authorizationToken);
          throw err;
        }
        const result = await response.json();
        returnUploadUrl(slot);
        circuit.recordSuccess();
        emitStorageMetric({
          provider: "b2",
          op: "upload",
          classification: "ok",
          providerStatus: 200,
          durationMs: now() - started,
          attempt,
          cacheHit: acquired.fromPool,
          circuitState: gate.state
        });
        return result;
      } catch (error) {
        slot = null;
        const err = error instanceof StorageError ? error : classifyB2HttpFailure(0, null, "upload");
        const isTimeoutOrNetwork = err.providerStatus === 0;
        if (isTimeoutOrNetwork) {
          sawAmbiguousOutcome = true;
          const reconciled = await reconcileLostWrite(env, fileName, expectedSha256);
          if (reconciled) {
            circuit.recordSuccess();
            emitStorageMetric({
              provider: "b2",
              op: "upload_reconcile",
              classification: "ok",
              durationMs: now() - started,
              attempt,
              circuitState: circuit.snapshot().state
            });
            return reconciled;
          }
        }
        lastError = err;
        circuit.recordFailure(err);
        emitStorageMetric({
          provider: "b2",
          op: "upload",
          classification: err.classification,
          code: err.code,
          providerStatus: err.providerStatus,
          providerCode: err.providerCode,
          durationMs: now() - started,
          attempt,
          circuitState: circuit.snapshot().state
        });
        if (!err.retryable || attempt >= maxAttempts) {
          if (sawAmbiguousOutcome && err.classification !== STORAGE_CLASSIFICATIONS.OBJECT_CORRUPTED) {
            throw new StorageError(
              503,
              "b2_unknown_write_outcome",
              "B2 upload outcome could not be confirmed after dispatch.",
              {
                provider: "b2",
                providerStatus: err.providerStatus,
                providerCode: err.providerCode,
                classification: STORAGE_CLASSIFICATIONS.UNKNOWN_WRITE_OUTCOME,
                retryable: true,
                retryAfter: err.retryAfterSec ?? 3
              }
            );
          }
          throw err;
        }
        await sleep(computeBackoffMs(attempt, err.retryAfterSec));
      }
    }
    throw lastError;
  }
  async function uploadJson(env, fileName, bytes, uploadOpts = {}) {
    return uploadBytes(env, fileName, bytes, "application/json", uploadOpts);
  }
  async function verifyBucket(env, { fresh = false } = {}) {
    const bucketId = String(env?.B2_BUCKET_ID || "").trim();
    const bucketName = String(env?.B2_BUCKET || "").trim();
    const cacheKey = `${bucketId}:${bucketName}`;
    const t = now();
    if (!fresh && bucketVerifyCache && bucketVerifyCache.cacheKey === cacheKey && bucketVerifyCache.expiresAt > t) {
      return bucketVerifyCache.bucket;
    }
    for (let attempt = 1; attempt <= 2; attempt++) {
      const auth = await authorize(env, attempt > 1);
      const storageApi = auth?.apiInfo?.storageApi;
      if (!storageApi?.apiUrl || !auth?.authorizationToken || !auth?.accountId || !bucketId || !bucketName) {
        throw new StorageError(503, "b2_bucket_not_configured", "B2 bucket configuration is incomplete.", {
          provider: "b2",
          classification: STORAGE_CLASSIFICATIONS.AUTH_FAILURE,
          retryable: false
        });
      }
      const gate = circuit.assertAllowed();
      const started = now();
      const response = await fetchWithDeadline(
        `${storageApi.apiUrl}/b2api/v4/b2_list_buckets`,
        {
          method: "POST",
          headers: {
            Authorization: auth.authorizationToken,
            "Content-Type": "application/json",
            Accept: "application/json"
          },
          body: JSON.stringify({ accountId: auth.accountId, bucketId }),
          cache: "no-store"
        },
        timeouts.bucket,
        "bucket"
      );
      if (response.status === 401 && attempt === 1) {
        invalidateAuth(auth.authorizationToken);
        continue;
      }
      if (!response.ok) {
        const retryAfterSec = parseRetryAfterSeconds(response.headers?.get("Retry-After"), now());
        const bodyJson = await readErrorJsonSafe(response);
        const err = classifyB2HttpFailure(response.status, bodyJson, "bucket", retryAfterSec);
        circuit.recordFailure(err);
        throw err;
      }
      const data = await response.json();
      const bucket = Array.isArray(data?.buckets) ? data.buckets.find((item) => item?.bucketId === bucketId && item?.bucketName === bucketName) : null;
      if (!bucket) {
        throw new StorageError(503, "b2_bucket_mismatch", "Configured B2 bucket could not be verified.", {
          provider: "b2",
          classification: STORAGE_CLASSIFICATIONS.PERMISSION_FAILURE,
          retryable: false
        });
      }
      circuit.recordSuccess();
      bucketVerifyCache = { cacheKey, bucket, expiresAt: now() + BUCKET_VERIFY_TTL_MS };
      emitStorageMetric({
        provider: "b2",
        op: "bucket_verify",
        classification: "ok",
        durationMs: now() - started,
        attempt,
        circuitState: gate.state
      });
      return bucket;
    }
    throw new StorageError(503, "b2_bucket_check_failed", "B2 bucket check failed.");
  }
  async function deleteObject(env, fileName) {
    const bucketId = String(env?.B2_BUCKET_ID || "").trim();
    if (!bucketId || !fileName) return { deleted: 0 };
    const auth = await authorize(env);
    const storageApi = auth?.apiInfo?.storageApi;
    if (!storageApi?.apiUrl || !auth?.authorizationToken) {
      throw new StorageError(503, "b2_delete_unavailable", "B2 delete configuration is incomplete.");
    }
    circuit.assertAllowed();
    const listResp = await fetchWithDeadline(
      `${storageApi.apiUrl}/b2api/v4/b2_list_file_versions`,
      {
        method: "POST",
        headers: {
          Authorization: auth.authorizationToken,
          "Content-Type": "application/json",
          Accept: "application/json"
        },
        body: JSON.stringify({
          bucketId,
          startFileName: fileName,
          prefix: fileName,
          maxFileCount: 100
        }),
        cache: "no-store"
      },
      timeouts.delete,
      "delete_list"
    );
    if (!listResp.ok) {
      const bodyJson = await readErrorJsonSafe(listResp);
      const err = classifyB2HttpFailure(listResp.status, bodyJson, "delete");
      circuit.recordFailure(err);
      throw err;
    }
    const listed = await listResp.json();
    const versions = (Array.isArray(listed?.files) ? listed.files : []).filter(
      (item) => item?.fileName === fileName && item?.fileId
    );
    let deleted = 0;
    for (const version of versions) {
      const delResp = await fetchWithDeadline(
        `${storageApi.apiUrl}/b2api/v4/b2_delete_file_version`,
        {
          method: "POST",
          headers: {
            Authorization: auth.authorizationToken,
            "Content-Type": "application/json",
            Accept: "application/json"
          },
          body: JSON.stringify({
            fileName: version.fileName,
            fileId: version.fileId
          }),
          cache: "no-store"
        },
        timeouts.delete,
        "delete_version"
      );
      if (delResp.ok || delResp.status === 404) {
        deleted += 1;
      } else {
        const bodyJson = await readErrorJsonSafe(delResp);
        const err = classifyB2HttpFailure(delResp.status, bodyJson, "delete");
        circuit.recordFailure(err);
        throw err;
      }
    }
    circuit.recordSuccess();
    return { deleted };
  }
  function resetCaches() {
    authCache = null;
    authInFlight.clear();
    uploadUrlPool = [];
    bucketVerifyCache = null;
    inFlightReads.clear();
    circuit.reset();
  }
  function getDiagnostics() {
    return {
      authCached: Boolean(authCache && authCache.expiresAt > now()),
      uploadUrlPoolSize: uploadUrlPool.filter((slot) => slot.expiresAt > now()).length,
      bucketVerifyCached: Boolean(bucketVerifyCache && bucketVerifyCache.expiresAt > now()),
      circuit: circuit.snapshot()
    };
  }
  return {
    authorize,
    verifyBucket,
    uploadBytes,
    uploadJson,
    downloadBytes,
    downloadRaw,
    downloadJson,
    deleteObject,
    resetCaches,
    getDiagnostics,
    circuit
  };
}
var defaultB2Client = createB2Client();

// workers/hub-api/src/storage/snapshot-store.js
var VALID_MODES = /* @__PURE__ */ new Set(["b2_only", "mirror", "failover_read", "dual_active"]);
var MAX_CACHE_ENTRIES = 8;
var MAX_CACHE_BYTES = 6 * 1024 * 1024;
var immutableByteCache = /* @__PURE__ */ new Map();
var immutableCacheBytes = 0;
var R2_TIMEOUT_MS = 1e4;
var r2Circuit = createCircuitBreaker({
  name: "r2",
  failureThreshold: 4,
  baseCooldownMs: 1e4,
  maxCooldownMs: 45e3,
  capCooldownMs: 45e3
});
async function sha256Hex(bytes) {
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", buf));
  return [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function validateStorageIdentity(key, checksum, { allowPublic = true, allowSynthetic = false } = {}) {
  if (typeof key !== "string" || !key || key.startsWith("/") || key.includes("\\")) {
    throw new StorageError(502, "storage_integrity", "Invalid snapshot object key.", {
      classification: STORAGE_CLASSIFICATIONS.OBJECT_CORRUPTED,
      retryable: false
    });
  }
  const parts = key.split("/");
  if (parts.some((part) => !part || part === "." || part === "..")) {
    throw new StorageError(502, "storage_integrity", "Invalid path segments in snapshot object key.", {
      classification: STORAGE_CLASSIFICATIONS.OBJECT_CORRUPTED,
      retryable: false
    });
  }
  if (typeof checksum !== "string" || !/^[a-f0-9]{64}$/.test(checksum)) {
    throw new StorageError(502, "storage_integrity", "Missing or invalid SHA-256 snapshot checksum.", {
      classification: STORAGE_CLASSIFICATIONS.OBJECT_CORRUPTED,
      retryable: false
    });
  }
  const shortHex = checksum.slice(0, 16);
  const privatePattern = /^private\/organizers\/[A-Za-z0-9._-]+\/tournaments\/[A-Za-z0-9._-]+\/revisions\/\d+-[a-f0-9]{16}(?:-restore)?\.json$/;
  const publicPattern = /^tournaments\/[A-Za-z0-9._-]+\/revisions\/\d+-[a-f0-9]{16}\.json$/;
  const syntheticPattern = /^private\/__synthetic_probes__\/[A-Za-z0-9._-]+\.json$/;
  if (privatePattern.test(key)) {
    if (!key.endsWith(`-${shortHex}.json`) && !key.endsWith(`-${shortHex}-restore.json`)) {
      throw new StorageError(502, "storage_integrity", "Private snapshot key checksum prefix mismatch.", {
        classification: STORAGE_CLASSIFICATIONS.OBJECT_CORRUPTED,
        retryable: false
      });
    }
    return;
  }
  if (allowPublic && publicPattern.test(key)) {
    if (!key.endsWith(`-${shortHex}.json`)) {
      throw new StorageError(502, "storage_integrity", "Public snapshot key checksum prefix mismatch.", {
        classification: STORAGE_CLASSIFICATIONS.OBJECT_CORRUPTED,
        retryable: false
      });
    }
    return;
  }
  if (allowSynthetic && syntheticPattern.test(key)) {
    return;
  }
  throw new StorageError(502, "storage_integrity", "Snapshot key does not match an allowed revision path.", {
    classification: STORAGE_CLASSIFICATIONS.OBJECT_CORRUPTED,
    retryable: false
  });
}
function getCachedBytes(cacheKey) {
  if (!immutableByteCache.has(cacheKey)) return null;
  const entry = immutableByteCache.get(cacheKey);
  immutableByteCache.delete(cacheKey);
  immutableByteCache.set(cacheKey, entry);
  return new Uint8Array(entry);
}
function setCachedBytes(cacheKey, bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0 || bytes.byteLength > 2 * 1024 * 1024) {
    return;
  }
  if (immutableByteCache.has(cacheKey)) {
    const existing = immutableByteCache.get(cacheKey);
    immutableCacheBytes -= existing.byteLength;
    immutableByteCache.delete(cacheKey);
  }
  while (immutableByteCache.size >= MAX_CACHE_ENTRIES || immutableCacheBytes + bytes.byteLength > MAX_CACHE_BYTES) {
    const oldestKey = immutableByteCache.keys().next().value;
    if (oldestKey === void 0) break;
    const evicted = immutableByteCache.get(oldestKey);
    immutableCacheBytes -= evicted.byteLength;
    immutableByteCache.delete(oldestKey);
  }
  immutableByteCache.set(cacheKey, new Uint8Array(bytes));
  immutableCacheBytes += bytes.byteLength;
}
function resetSnapshotCache() {
  immutableByteCache.clear();
  immutableCacheBytes = 0;
  r2Circuit.reset();
}
function getSnapshotCacheStats() {
  return {
    entries: immutableByteCache.size,
    bytes: immutableCacheBytes,
    r2Circuit: r2Circuit.snapshot()
  };
}
async function withTimeout(promise, timeoutMs, label) {
  let timer = null;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          reject(
            new StorageError(503, `r2_${label}_timeout`, `R2 ${label} timed out after ${timeoutMs}ms.`, {
              provider: "r2",
              providerCode: "timeout",
              classification: STORAGE_CLASSIFICATIONS.PROVIDER_UNAVAILABLE,
              retryable: true,
              retryAfter: 2
            })
          );
        }, timeoutMs);
      })
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
function makeR2BucketAdapter(bucket, { circuit = r2Circuit, timeoutMs = R2_TIMEOUT_MS, now = () => Date.now() } = {}) {
  if (!bucket || typeof bucket.get !== "function" || typeof bucket.put !== "function") {
    return null;
  }
  return {
    name: "r2",
    circuit,
    async read(key) {
      const gate = circuit.assertAllowed();
      const started = now();
      try {
        const obj = await withTimeout(bucket.get(key), timeoutMs, "read");
        if (!obj) {
          circuit.recordSuccess();
          emitStorageMetric({ provider: "r2", op: "read", classification: "object_missing", durationMs: now() - started, circuitState: gate.state });
          return null;
        }
        const bytes = new Uint8Array(await obj.arrayBuffer());
        circuit.recordSuccess();
        emitStorageMetric({ provider: "r2", op: "read", classification: "ok", durationMs: now() - started, circuitState: gate.state });
        return bytes;
      } catch (error) {
        const err = error instanceof StorageError ? error : new StorageError(503, "r2_read_failed", "R2 object read failed.", {
          provider: "r2",
          classification: STORAGE_CLASSIFICATIONS.PROVIDER_UNAVAILABLE,
          retryable: true,
          retryAfter: 2
        });
        circuit.recordFailure(err);
        emitStorageMetric({ provider: "r2", op: "read", classification: err.classification, code: err.code, durationMs: now() - started, circuitState: circuit.snapshot().state });
        throw err;
      }
    },
    async putIfAbsent(key, bytes) {
      const gate = circuit.assertAllowed();
      const started = now();
      try {
        await withTimeout(
          bucket.put(key, bytes, {
            onlyIf: { etagDoesNotMatch: "*" },
            httpMetadata: { contentType: "application/json" }
          }),
          timeoutMs,
          "write"
        );
        circuit.recordSuccess();
        emitStorageMetric({ provider: "r2", op: "write", classification: "ok", durationMs: now() - started, circuitState: gate.state });
      } catch (error) {
        const msg = String(error?.message || "").toLowerCase();
        if (error?.status === 412 || msg.includes("precondition") || msg.includes("412")) {
          circuit.recordSuccess();
          return;
        }
        const err = error instanceof StorageError ? error : new StorageError(503, "r2_write_failed", "R2 object write failed.", {
          provider: "r2",
          classification: STORAGE_CLASSIFICATIONS.PROVIDER_UNAVAILABLE,
          retryable: true,
          retryAfter: 2
        });
        circuit.recordFailure(err);
        emitStorageMetric({ provider: "r2", op: "write", classification: err.classification, code: err.code, durationMs: now() - started, circuitState: circuit.snapshot().state });
        throw err;
      }
    },
    async delete(key) {
      if (typeof bucket.delete !== "function") return;
      const gate = circuit.assertAllowed();
      const started = now();
      try {
        await withTimeout(bucket.delete(key), timeoutMs, "delete");
        circuit.recordSuccess();
        emitStorageMetric({ provider: "r2", op: "delete", classification: "ok", durationMs: now() - started, circuitState: gate.state });
      } catch (error) {
        const err = error instanceof StorageError ? error : new StorageError(503, "r2_delete_failed", "R2 object delete failed.", {
          provider: "r2",
          classification: STORAGE_CLASSIFICATIONS.PROVIDER_UNAVAILABLE,
          retryable: true
        });
        circuit.recordFailure(err);
        throw err;
      }
    }
  };
}
function makeB2StorageAdapter(env, b2Client = defaultB2Client) {
  return {
    name: "b2",
    circuit: b2Client.circuit,
    async read(key) {
      const loaded = await b2Client.downloadBytes(env, key);
      return loaded ? loaded.bytes : null;
    },
    async putIfAbsent(key, bytes, expectedSha256) {
      await b2Client.uploadJson(env, key, bytes, { expectedSha256 });
    },
    async delete(key) {
      await b2Client.deleteObject(env, key);
    }
  };
}
function resolveStorageConfig(env) {
  const hasR2 = Boolean(
    env?.SNAPSHOT_R2 && typeof env.SNAPSHOT_R2.get === "function" && typeof env.SNAPSHOT_R2.put === "function"
  );
  const rawMode = String(env?.STORAGE_MODE || (hasR2 ? "mirror" : "b2_only")).trim().toLowerCase();
  const mode = !hasR2 ? "b2_only" : VALID_MODES.has(rawMode) ? rawMode : "mirror";
  const rawPreferred = String(env?.STORAGE_PREFERRED_READ || "").trim().toLowerCase();
  const preferredRead = mode === "b2_only" || mode === "mirror" ? "b2" : rawPreferred === "b2" || rawPreferred === "r2" ? rawPreferred : "r2";
  return {
    hasR2,
    mode,
    preferredRead,
    activeBackends: mode === "b2_only" ? ["b2"] : ["b2", "r2"],
    requiredWriteBackend: mode === "dual_active" ? null : "b2"
  };
}
function createSnapshotStorageForEnv(env, options = {}) {
  const b2Client = options.b2Client || defaultB2Client;
  const config = options.config || resolveStorageConfig(env);
  const adapters = {
    b2: options.b2Adapter || makeB2StorageAdapter(env, b2Client),
    r2: options.r2Adapter || (config.hasR2 ? makeR2BucketAdapter(env.SNAPSHOT_R2, options.r2Options) : null)
  };
  const cacheNamespace = String(env?.B2_BUCKET || "default");
  const useCache = options.useCache !== false;
  async function verifyBytes(bytes, checksum, provider) {
    if (!(bytes instanceof Uint8Array)) {
      throw new StorageError(502, "storage_integrity", "Snapshot payload is not binary bytes.", {
        provider,
        classification: STORAGE_CLASSIFICATIONS.OBJECT_CORRUPTED,
        retryable: false
      });
    }
    const actual = await sha256Hex(bytes);
    if (actual !== checksum) {
      emitStorageMetric({
        provider,
        op: "verify",
        classification: STORAGE_CLASSIFICATIONS.OBJECT_CORRUPTED,
        code: "storage_checksum_mismatch"
      });
      throw new StorageError(502, "storage_checksum_mismatch", `Snapshot checksum mismatch on ${provider}.`, {
        provider,
        classification: STORAGE_CLASSIFICATIONS.OBJECT_CORRUPTED,
        retryable: false
      });
    }
    return bytes;
  }
  async function readFromBackend(backend, key, checksum) {
    const adapter = adapters[backend];
    if (!adapter) return null;
    const bytes = await adapter.read(key);
    if (bytes === null) return null;
    return verifyBytes(bytes, checksum, backend);
  }
  async function writeToBackend(backend, key, checksum, bytes) {
    const adapter = adapters[backend];
    if (!adapter) {
      throw new StorageError(503, `${backend}_not_configured`, `Storage backend ${backend} is not bound.`, {
        provider: backend,
        classification: STORAGE_CLASSIFICATIONS.PROVIDER_UNAVAILABLE,
        retryable: false
      });
    }
    if (backend === "r2") {
      try {
        const existing = await readFromBackend(backend, key, checksum);
        if (existing !== null) return backend;
      } catch (err) {
        if (err?.classification === STORAGE_CLASSIFICATIONS.OBJECT_CORRUPTED) throw err;
      }
    }
    await adapter.putIfAbsent(key, bytes, checksum);
    if (backend === "r2") {
      const verified = await readFromBackend(backend, key, checksum);
      if (verified === null) {
        throw new StorageError(503, "r2_write_unconfirmed", "R2 write could not be verified.", {
          provider: "r2",
          classification: STORAGE_CLASSIFICATIONS.UNKNOWN_WRITE_OUTCOME,
          retryable: true
        });
      }
    }
    return backend;
  }
  async function readExact({ key, checksum, allowPublic = true, allowSynthetic = false }) {
    validateStorageIdentity(key, checksum, { allowPublic, allowSynthetic });
    const cacheKey = `${cacheNamespace}::${key}::${checksum}`;
    if (useCache && !allowSynthetic) {
      const hit = getCachedBytes(cacheKey);
      if (hit) {
        emitStorageMetric({ provider: "dual", op: "read", classification: "ok", cacheHit: true, durationMs: 0 });
        return { bytes: hit, backend: "memory_cache", recoveredFrom: null };
      }
    }
    const order = config.mode === "b2_only" || !adapters.r2 ? ["b2"] : config.preferredRead === "r2" ? ["r2", "b2"] : ["b2", "r2"];
    let lastError = null;
    let missingCount = 0;
    let corruptedBackend = null;
    for (const backend of order) {
      try {
        const bytes = await readFromBackend(backend, key, checksum);
        if (bytes !== null) {
          if (useCache && !allowSynthetic) setCachedBytes(cacheKey, bytes);
          return {
            bytes,
            backend,
            recoveredFrom: corruptedBackend
          };
        }
        missingCount += 1;
      } catch (error) {
        if (error?.classification === STORAGE_CLASSIFICATIONS.OBJECT_CORRUPTED) {
          corruptedBackend = backend;
        }
        lastError = error;
      }
    }
    if (corruptedBackend) {
      throw new StorageError(502, "storage_checksum_mismatch", "Stored snapshot failed integrity verification.", {
        provider: corruptedBackend,
        classification: STORAGE_CLASSIFICATIONS.OBJECT_CORRUPTED,
        retryable: false
      });
    }
    if (missingCount === order.length) {
      return null;
    }
    throw lastError || new StorageError(503, "snapshot_storage_unavailable", "No verified copy of this snapshot revision is currently available.", {
      classification: STORAGE_CLASSIFICATIONS.PROVIDER_UNAVAILABLE,
      retryable: true,
      retryAfter: 5
    });
  }
  async function readJsonExact({ key, checksum, allowPublic = true }) {
    const loaded = await readExact({ key, checksum, allowPublic });
    if (!loaded) return null;
    try {
      const snapshot = JSON.parse(new TextDecoder().decode(loaded.bytes));
      return { ...loaded, snapshot };
    } catch {
      throw new StorageError(502, "invalid_stored_snapshot", "Stored snapshot is not valid JSON.", {
        provider: loaded.backend,
        classification: STORAGE_CLASSIFICATIONS.OBJECT_CORRUPTED,
        retryable: false
      });
    }
  }
  async function writeExact({ key, checksum, bytes, allowPublic = true, allowSynthetic = false }) {
    validateStorageIdentity(key, checksum, { allowPublic, allowSynthetic });
    const payload = await verifyBytes(new Uint8Array(bytes), checksum, "caller");
    const backends = config.activeBackends.filter((name) => Boolean(adapters[name]));
    if (!backends.length) {
      throw new StorageError(503, "snapshot_storage_unavailable", "No storage provider is configured.", {
        classification: STORAGE_CLASSIFICATIONS.PROVIDER_UNAVAILABLE,
        retryable: false
      });
    }
    const results = await Promise.allSettled(
      backends.map((backend) => writeToBackend(backend, key, checksum, payload))
    );
    const durable = [];
    const pending = [];
    const errors = {};
    let integrityConflict = null;
    results.forEach((outcome, index) => {
      const backend = backends[index];
      if (outcome.status === "fulfilled") {
        durable.push(backend);
      } else {
        pending.push(backend);
        errors[backend] = outcome.reason;
        if (outcome.reason?.classification === STORAGE_CLASSIFICATIONS.OBJECT_CORRUPTED) {
          integrityConflict = outcome.reason;
        }
      }
    });
    if (integrityConflict) {
      throw integrityConflict;
    }
    if (config.requiredWriteBackend && !durable.includes(config.requiredWriteBackend)) {
      throw errors[config.requiredWriteBackend] || new StorageError(
        503,
        "snapshot_storage_unavailable",
        `Required storage provider ${config.requiredWriteBackend} failed.`,
        {
          provider: config.requiredWriteBackend,
          classification: STORAGE_CLASSIFICATIONS.PROVIDER_UNAVAILABLE,
          retryable: true,
          retryAfter: 5
        }
      );
    }
    if (!durable.length) {
      const firstErr = Object.values(errors)[0];
      throw firstErr instanceof StorageError ? firstErr : new StorageError(
        503,
        "snapshot_storage_unavailable",
        "All storage providers failed while saving snapshot.",
        {
          classification: STORAGE_CLASSIFICATIONS.PROVIDER_UNAVAILABLE,
          retryable: true,
          retryAfter: 5
        }
      );
    }
    if (config.hasR2 && config.mode !== "b2_only" && !durable.includes("r2") && !pending.includes("r2")) {
      pending.push("r2");
    }
    const cacheKey = `${cacheNamespace}::${key}::${checksum}`;
    if (useCache && !allowSynthetic) {
      setCachedBytes(cacheKey, payload);
    }
    return {
      mode: config.mode,
      durable,
      pending,
      degraded: pending.length > 0,
      b2State: durable.includes("b2") ? "verified" : pending.includes("b2") ? "pending" : "unconfigured",
      r2State: !config.hasR2 ? "unconfigured" : durable.includes("r2") ? "verified" : "pending",
      errors
    };
  }
  async function deleteExactEverywhere(key) {
    const outcomes = {};
    for (const backend of ["b2", "r2"]) {
      const adapter = adapters[backend];
      if (!adapter || typeof adapter.delete !== "function") continue;
      try {
        await adapter.delete(key);
        outcomes[backend] = "deleted";
      } catch (error) {
        outcomes[backend] = error?.code || "failed";
      }
    }
    for (const cacheKey of [...immutableByteCache.keys()]) {
      if (cacheKey.includes(`::${key}::`)) {
        const evicted = immutableByteCache.get(cacheKey);
        immutableCacheBytes -= evicted.byteLength;
        immutableByteCache.delete(cacheKey);
      }
    }
    return outcomes;
  }
  return {
    config,
    adapters,
    readExact,
    readJsonExact,
    writeExact,
    deleteExactEverywhere
  };
}

// workers/hub-api/src/storage/repair-queue.js
var DEFAULT_LEASE_MS = 6e4;
var BASE_REPAIR_RETRY_MS = 15e3;
var MAX_REPAIR_RETRY_MS = 9e5;
function buildReplicaUpsertStatement(db, { objectKey, tournamentId, revision, checksum, sizeBytes, b2State, r2State, now }) {
  const b2VerifiedAt = b2State === "verified" ? now : null;
  const r2VerifiedAt = r2State === "verified" ? now : null;
  return db.prepare(`
    INSERT INTO cloud_object_replicas (
      object_key, cloud_tournament_id, revision, checksum, size_bytes,
      b2_state, r2_state, b2_verified_at, r2_verified_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (object_key) DO UPDATE SET
      b2_state = CASE WHEN excluded.b2_state = 'verified' THEN 'verified' ELSE cloud_object_replicas.b2_state END,
      r2_state = CASE WHEN excluded.r2_state = 'verified' THEN 'verified' ELSE cloud_object_replicas.r2_state END,
      b2_verified_at = COALESCE(excluded.b2_verified_at, cloud_object_replicas.b2_verified_at),
      r2_verified_at = COALESCE(excluded.r2_verified_at, cloud_object_replicas.r2_verified_at),
      updated_at = excluded.updated_at
  `).bind(
    objectKey,
    tournamentId,
    revision,
    checksum,
    sizeBytes,
    b2State,
    r2State,
    b2VerifiedAt,
    r2VerifiedAt,
    now
  );
}
function buildRepairEnqueueStatements(db, { objectKey, tournamentId, revision, checksum, pending = [], now }) {
  const statements = [];
  for (const targetBackend of pending) {
    if (targetBackend !== "b2" && targetBackend !== "r2") continue;
    statements.push(
      db.prepare(`
        INSERT INTO cloud_replica_repair_queue (
          id, object_key, cloud_tournament_id, revision, checksum,
          target_backend, action, status, attempts, next_attempt_at,
          lease_owner, lease_expires_at, last_error_code, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'copy', 'pending', 0, ?, NULL, NULL, NULL, ?, ?)
        ON CONFLICT (object_key, target_backend, action) DO UPDATE SET
          status = CASE WHEN cloud_replica_repair_queue.status = 'completed' THEN 'completed' ELSE 'pending' END,
          next_attempt_at = excluded.next_attempt_at,
          updated_at = excluded.updated_at
      `).bind(
        `repair:${crypto.randomUUID()}`,
        objectKey,
        tournamentId,
        revision,
        checksum,
        targetBackend,
        now,
        now,
        now
      )
    );
  }
  return statements;
}
function buildDeleteTombstoneStatements(db, { tournamentId, organizerId, objectKeys = [], now, hasR2 = false }) {
  const statements = [
    db.prepare(`
      INSERT INTO cloud_deleted_tournaments (tournament_id, organizer_id, deleted_at)
      VALUES (?, ?, ?)
      ON CONFLICT (tournament_id) DO UPDATE SET deleted_at = excluded.deleted_at
    `).bind(tournamentId, organizerId, now),
    db.prepare(`
      UPDATE cloud_replica_repair_queue
      SET status = 'cancelled', lease_owner = NULL, lease_expires_at = NULL, updated_at = ?
      WHERE cloud_tournament_id = ? AND action = 'copy' AND status IN ('pending', 'in_progress')
    `).bind(now, tournamentId),
    db.prepare(`
      DELETE FROM cloud_object_replicas WHERE cloud_tournament_id = ?
    `).bind(tournamentId)
  ];
  const backends = hasR2 ? ["b2", "r2"] : ["b2"];
  for (const objectKey of objectKeys) {
    for (const backend of backends) {
      statements.push(
        db.prepare(`
          INSERT INTO cloud_replica_repair_queue (
            id, object_key, cloud_tournament_id, revision, checksum,
            target_backend, action, status, attempts, next_attempt_at,
            lease_owner, lease_expires_at, last_error_code, created_at, updated_at
          ) VALUES (?, ?, ?, 0, '', ?, 'delete', 'pending', 0, ?, NULL, NULL, NULL, ?, ?)
          ON CONFLICT (object_key, target_backend, action) DO UPDATE SET
            status = 'pending',
            next_attempt_at = excluded.next_attempt_at,
            lease_owner = NULL,
            lease_expires_at = NULL,
            updated_at = excluded.updated_at
        `).bind(
          `del:${crypto.randomUUID()}`,
          objectKey,
          tournamentId,
          backend,
          now,
          now,
          now
        )
      );
    }
  }
  return statements;
}
async function isRevisionAuthoritative(db, tournamentId, revision, objectKey, checksum) {
  const tombstone = await db.prepare(
    `SELECT tournament_id FROM cloud_deleted_tournaments WHERE tournament_id = ? LIMIT 1`
  ).bind(tournamentId).first();
  if (tombstone) return { alive: false, reason: "tombstoned" };
  const parent = await db.prepare(
    `SELECT id FROM cloud_tournaments WHERE id = ? LIMIT 1`
  ).bind(tournamentId).first();
  if (!parent) return { alive: false, reason: "tournament_missing" };
  const rev = await db.prepare(`
    SELECT object_key, checksum
    FROM cloud_revisions
    WHERE cloud_tournament_id = ? AND revision = ?
    LIMIT 1
  `).bind(tournamentId, revision).first();
  if (!rev || rev.object_key !== objectKey || rev.checksum !== checksum) {
    return { alive: false, reason: "revision_missing" };
  }
  return { alive: true };
}
async function processReplicaRepairBatch(env, {
  limit = 10,
  leaseOwner = `worker-${crypto.randomUUID().slice(0, 8)}`,
  nowMs = Date.now(),
  storageOptions = {}
} = {}) {
  const db = env?.DB;
  if (!db) throw new Error("D1 DB binding is required.");
  const nowIso = new Date(nowMs).toISOString();
  const leaseExpiresIso = new Date(nowMs + DEFAULT_LEASE_MS).toISOString();
  const boundedLimit = Math.max(1, Math.min(50, Number(limit) || 10));
  const due = await db.prepare(`
    SELECT *
    FROM cloud_replica_repair_queue
    WHERE (
      (status = 'pending' AND next_attempt_at <= ?)
      OR (status = 'in_progress' AND lease_expires_at IS NOT NULL AND lease_expires_at <= ?)
    )
    ORDER BY created_at ASC
    LIMIT ?
  `).bind(nowIso, nowIso, boundedLimit).all();
  const store = createSnapshotStorageForEnv(env, { ...storageOptions, useCache: false });
  const summary = {
    claimed: 0,
    repaired: 0,
    deleted: 0,
    cancelled: 0,
    failed: 0
  };
  for (const job of due?.results || []) {
    const claim = await db.prepare(`
      UPDATE cloud_replica_repair_queue
      SET status = 'in_progress', lease_owner = ?, lease_expires_at = ?, updated_at = ?
      WHERE id = ?
        AND (
          (status = 'pending' AND next_attempt_at <= ?)
          OR (status = 'in_progress' AND lease_expires_at IS NOT NULL AND lease_expires_at <= ?)
        )
    `).bind(leaseOwner, leaseExpiresIso, nowIso, job.id, nowIso, nowIso).run();
    if (Number(claim?.meta?.changes || 0) !== 1) {
      continue;
    }
    summary.claimed += 1;
    try {
      if (job.action === "delete") {
        const adapter = store.adapters[job.target_backend];
        if (adapter && typeof adapter.delete === "function") {
          await adapter.delete(job.object_key);
        }
        await db.prepare(`
          UPDATE cloud_replica_repair_queue
          SET status = 'completed', lease_owner = NULL, lease_expires_at = NULL, last_error_code = NULL, updated_at = ?
          WHERE id = ?
        `).bind(nowIso, job.id).run();
        summary.deleted += 1;
        continue;
      }
      const authCheck = await isRevisionAuthoritative(
        db,
        job.cloud_tournament_id,
        Number(job.revision),
        job.object_key,
        job.checksum
      );
      if (!authCheck.alive) {
        await store.deleteExactEverywhere(job.object_key);
        await db.prepare(`
          UPDATE cloud_replica_repair_queue
          SET status = 'cancelled', lease_owner = NULL, lease_expires_at = NULL, last_error_code = ?, updated_at = ?
          WHERE id = ?
        `).bind(authCheck.reason, nowIso, job.id).run();
        summary.cancelled += 1;
        continue;
      }
      const sourceBackend = job.target_backend === "r2" ? "b2" : "r2";
      const sourceAdapter = store.adapters[sourceBackend];
      const targetAdapter = store.adapters[job.target_backend];
      if (!sourceAdapter || !targetAdapter) {
        throw new Error(`missing_backend_${job.target_backend}`);
      }
      const bytes = await sourceAdapter.read(job.object_key);
      if (!bytes) {
        throw new Error(`source_missing_${sourceBackend}`);
      }
      const actualSha = await sha256Hex(bytes);
      if (actualSha !== job.checksum) {
        throw new Error(`source_corrupted_${sourceBackend}`);
      }
      await targetAdapter.putIfAbsent(job.object_key, bytes, job.checksum);
      const verifiedBytes = await targetAdapter.read(job.object_key);
      if (!verifiedBytes || await sha256Hex(verifiedBytes) !== job.checksum) {
        throw new Error(`target_verify_failed_${job.target_backend}`);
      }
      const colState = job.target_backend === "r2" ? "r2_state" : "b2_state";
      const colTime = job.target_backend === "r2" ? "r2_verified_at" : "b2_verified_at";
      await db.batch([
        db.prepare(`
          INSERT INTO cloud_object_replicas (
            object_key, cloud_tournament_id, revision, checksum, size_bytes,
            b2_state, r2_state, b2_verified_at, r2_verified_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (object_key) DO UPDATE SET
            ${colState} = 'verified',
            ${colTime} = ?,
            updated_at = ?
        `).bind(
          job.object_key,
          job.cloud_tournament_id,
          Number(job.revision),
          job.checksum,
          bytes.byteLength,
          "verified",
          "verified",
          nowIso,
          nowIso,
          nowIso,
          nowIso,
          nowIso
        ),
        db.prepare(`
          UPDATE cloud_replica_repair_queue
          SET status = 'completed', lease_owner = NULL, lease_expires_at = NULL, last_error_code = NULL, updated_at = ?
          WHERE id = ?
        `).bind(nowIso, job.id)
      ]);
      summary.repaired += 1;
      emitStorageMetric({ provider: job.target_backend, op: "repair", classification: "ok" });
    } catch (error) {
      const attempts = Number(job.attempts || 0) + 1;
      const delayMs = Math.min(MAX_REPAIR_RETRY_MS, BASE_REPAIR_RETRY_MS * Math.pow(2, Math.min(6, attempts - 1)));
      const nextAttemptIso = new Date(nowMs + delayMs).toISOString();
      const errCode = String(error?.code || error?.message || "repair_failed").slice(0, 64);
      await db.prepare(`
        UPDATE cloud_replica_repair_queue
        SET status = 'pending', attempts = ?, next_attempt_at = ?, lease_owner = NULL, lease_expires_at = NULL, last_error_code = ?, updated_at = ?
        WHERE id = ?
      `).bind(attempts, nextAttemptIso, errCode, nowIso, job.id).run();
      summary.failed += 1;
      emitStorageMetric({ provider: job.target_backend, op: "repair", classification: "provider_unavailable", code: errCode });
    }
  }
  return summary;
}
async function backfillReplicasBatch(env, {
  afterTournamentId = "",
  afterRevision = 0,
  limit = 20,
  nowMs = Date.now(),
  storageOptions = {}
} = {}) {
  const db = env?.DB;
  if (!db) throw new Error("D1 DB binding is required.");
  const config = resolveStorageConfig(env);
  if (!config.hasR2) {
    throw new Error("R2 binding SNAPSHOT_R2 is required before running replica backfill.");
  }
  const nowIso = new Date(nowMs).toISOString();
  const boundedLimit = Math.max(1, Math.min(50, Number(limit) || 20));
  const store = createSnapshotStorageForEnv(env, { ...storageOptions, useCache: false });
  const rows = await db.prepare(`
    SELECT
      r.cloud_tournament_id,
      r.revision,
      r.object_key,
      r.checksum,
      r.size_bytes,
      rep.b2_state,
      rep.r2_state
    FROM cloud_revisions r
    INNER JOIN cloud_tournaments t ON t.id = r.cloud_tournament_id
    LEFT JOIN cloud_deleted_tournaments d ON d.tournament_id = r.cloud_tournament_id
    LEFT JOIN cloud_object_replicas rep ON rep.object_key = r.object_key
    WHERE d.tournament_id IS NULL
      AND (
        r.cloud_tournament_id > ?
        OR (r.cloud_tournament_id = ? AND r.revision > ?)
      )
    ORDER BY r.cloud_tournament_id ASC, r.revision ASC
    LIMIT ?
  `).bind(afterTournamentId, afterTournamentId, Number(afterRevision) || 0, boundedLimit).all();
  const items = rows?.results || [];
  let backfilled = 0;
  let alreadyVerified = 0;
  let missingInSource = 0;
  let failed = 0;
  let lastTournamentId = afterTournamentId;
  let lastRevision = Number(afterRevision) || 0;
  for (const item of items) {
    lastTournamentId = item.cloud_tournament_id;
    lastRevision = Number(item.revision);
    if (item.r2_state === "verified" && item.b2_state === "verified") {
      alreadyVerified += 1;
      continue;
    }
    try {
      let r2Bytes = null;
      try {
        r2Bytes = await store.adapters.r2.read(item.object_key);
      } catch {
        r2Bytes = null;
      }
      const r2Ok = r2Bytes && await sha256Hex(r2Bytes) === item.checksum;
      if (r2Ok && item.b2_state === "verified") {
        alreadyVerified += 1;
        continue;
      }
      const b2Bytes = await store.adapters.b2.read(item.object_key);
      if (!b2Bytes) {
        await db.prepare(`
          INSERT INTO cloud_object_replicas (
            object_key, cloud_tournament_id, revision, checksum, size_bytes,
            b2_state, r2_state, b2_verified_at, r2_verified_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, 'missing', ?, NULL, ?, ?)
          ON CONFLICT (object_key) DO UPDATE SET
            b2_state = 'missing',
            updated_at = excluded.updated_at
        `).bind(
          item.object_key,
          item.cloud_tournament_id,
          lastRevision,
          item.checksum,
          Number(item.size_bytes || 0),
          r2Ok ? "verified" : "missing",
          r2Ok ? nowIso : null,
          nowIso
        ).run();
        missingInSource += 1;
        continue;
      }
      const b2Sha = await sha256Hex(b2Bytes);
      if (b2Sha !== item.checksum) {
        failed += 1;
        continue;
      }
      if (!r2Ok) {
        await store.adapters.r2.putIfAbsent(item.object_key, b2Bytes, item.checksum);
        const verified = await store.adapters.r2.read(item.object_key);
        if (!verified || await sha256Hex(verified) !== item.checksum) {
          failed += 1;
          continue;
        }
      }
      await buildReplicaUpsertStatement(db, {
        objectKey: item.object_key,
        tournamentId: item.cloud_tournament_id,
        revision: lastRevision,
        checksum: item.checksum,
        sizeBytes: b2Bytes.byteLength,
        b2State: "verified",
        r2State: "verified",
        now: nowIso
      }).run();
      backfilled += 1;
    } catch {
      failed += 1;
    }
  }
  return {
    processed: items.length,
    backfilled,
    alreadyVerified,
    missingInSource,
    failed,
    nextCursor: {
      afterTournamentId: lastTournamentId,
      afterRevision: lastRevision
    },
    done: items.length < boundedLimit
  };
}
async function getStorageMonitoringSummary(env) {
  const db = env?.DB;
  const config = resolveStorageConfig(env);
  const cacheStats = getSnapshotCacheStats();
  const b2Diagnostics = defaultB2Client.getDiagnostics();
  let d1Healthy = false;
  let d1LatencyMs = null;
  let totalRevisions = 0;
  let b2Verified = 0;
  let r2Verified = 0;
  let dualVerified = 0;
  let unreplicated = 0;
  let repairBacklog = 0;
  let oldestUnrepairedAt = null;
  if (db) {
    const t0 = Date.now();
    try {
      await db.prepare("SELECT 1 AS ok").first();
      d1Healthy = true;
      d1LatencyMs = Date.now() - t0;
      const revCount = await db.prepare(`
        SELECT COUNT(*) AS cnt
        FROM cloud_revisions r
        LEFT JOIN cloud_deleted_tournaments d ON d.tournament_id = r.cloud_tournament_id
        WHERE d.tournament_id IS NULL
      `).first();
      totalRevisions = Number(revCount?.cnt || 0);
      const repRow = await db.prepare(`
        SELECT
          SUM(CASE WHEN b2_state = 'verified' THEN 1 ELSE 0 END) AS b2_verified,
          SUM(CASE WHEN r2_state = 'verified' THEN 1 ELSE 0 END) AS r2_verified,
          SUM(CASE WHEN b2_state = 'verified' AND r2_state = 'verified' THEN 1 ELSE 0 END) AS dual_verified
        FROM cloud_object_replicas
      `).first();
      b2Verified = Number(repRow?.b2_verified || 0);
      r2Verified = Number(repRow?.r2_verified || 0);
      dualVerified = Number(repRow?.dual_verified || 0);
      unreplicated = Math.max(0, totalRevisions - (config.hasR2 ? dualVerified : b2Verified));
      const queueRow = await db.prepare(`
        SELECT
          COUNT(*) AS backlog,
          MIN(created_at) AS oldest_created_at
        FROM cloud_replica_repair_queue
        WHERE status IN ('pending', 'in_progress')
      `).first();
      repairBacklog = Number(queueRow?.backlog || 0);
      oldestUnrepairedAt = queueRow?.oldest_created_at || null;
    } catch {
      d1Healthy = false;
    }
  }
  return {
    ok: d1Healthy,
    storageMode: config.mode,
    preferredRead: config.preferredRead,
    r2Bound: config.hasR2,
    d1: { healthy: d1Healthy, latencyMs: d1LatencyMs },
    b2: b2Diagnostics,
    r2: { bound: config.hasR2, circuit: cacheStats.r2Circuit },
    cache: { entries: cacheStats.entries, bytes: cacheStats.bytes },
    coverage: {
      totalRevisions,
      b2Verified,
      r2Verified,
      dualVerified,
      unreplicated
    },
    repair: {
      backlog: repairBacklog,
      oldestUnrepairedAt
    },
    recentMetrics: getRecentStorageMetrics().slice(-25)
  };
}
async function runSyntheticStorageProbe(env, options = {}) {
  const config = resolveStorageConfig(env);
  const store = createSnapshotStorageForEnv(env, { ...options, useCache: false });
  const probeId = crypto.randomUUID();
  const key = `private/__synthetic_probes__/probe-${probeId}.json`;
  const payloadBytes = new TextEncoder().encode(
    JSON.stringify({ synthetic: true, probeId, ts: (/* @__PURE__ */ new Date()).toISOString() })
  );
  const checksum = await sha256Hex(payloadBytes);
  const report = {
    ok: false,
    probeId,
    d1: { ok: false, latencyMs: null },
    b2: { ok: false, writeMs: null, readMs: null, deleteMs: null, errorCode: null },
    r2: { bound: config.hasR2, ok: false, writeMs: null, readMs: null, deleteMs: null, errorCode: null }
  };
  if (env?.DB) {
    const t0 = Date.now();
    try {
      const row = await env.DB.prepare("SELECT 1 AS ok").first();
      report.d1.ok = Number(row?.ok) === 1;
      report.d1.latencyMs = Date.now() - t0;
    } catch (error) {
      report.d1.errorCode = String(error?.code || "d1_failed");
    }
  }
  try {
    const w0 = Date.now();
    await store.adapters.b2.putIfAbsent(key, payloadBytes, checksum);
    report.b2.writeMs = Date.now() - w0;
    const r0 = Date.now();
    const readBytes = await store.adapters.b2.read(key);
    report.b2.readMs = Date.now() - r0;
    if (!readBytes || await sha256Hex(readBytes) !== checksum) {
      throw new Error("b2_probe_checksum_mismatch");
    }
    const d0 = Date.now();
    await store.adapters.b2.delete(key);
    report.b2.deleteMs = Date.now() - d0;
    report.b2.ok = true;
  } catch (error) {
    report.b2.errorCode = String(error?.code || error?.message || "b2_probe_failed").slice(0, 64);
    try {
      await store.adapters.b2.delete(key);
    } catch {
    }
  }
  if (config.hasR2 && store.adapters.r2) {
    try {
      const w0 = Date.now();
      await store.adapters.r2.putIfAbsent(key, payloadBytes, checksum);
      report.r2.writeMs = Date.now() - w0;
      const r0 = Date.now();
      const readBytes = await store.adapters.r2.read(key);
      report.r2.readMs = Date.now() - r0;
      if (!readBytes || await sha256Hex(readBytes) !== checksum) {
        throw new Error("r2_probe_checksum_mismatch");
      }
      const d0 = Date.now();
      await store.adapters.r2.delete(key);
      report.r2.deleteMs = Date.now() - d0;
      report.r2.ok = true;
    } catch (error) {
      report.r2.errorCode = String(error?.code || error?.message || "r2_probe_failed").slice(0, 64);
      try {
        await store.adapters.r2.delete(key);
      } catch {
      }
    }
  }
  report.ok = report.d1.ok && report.b2.ok && (!config.hasR2 || report.r2.ok);
  return report;
}

// workers/hub-api/src/worker.js
var API_VERSION = "v1";
var SCHEMA_VERSION = "1.0";
var PRODUCT = "Chess-Publisher";
var MAX_ORGANIZER_BYTES = 16 * 1024;
var MAX_PARTICIPANT_TOKEN_BYTES = 16 * 1024;
var MIN_PUBLISH_INTERVAL_MS = 2e3;
var RECOVERY_DAYS = 30;
var HUB_LINEAGE_MARKERS = [
  "arbiter_snapshot_b2_v1",
  "arbiter_canonical_snapshot_read_v1",
  "arbiter_conditional_snapshot_read_v1",
  "private_cloud_sync_lineage_v1",
  "arbiter_pending_delivery_replace_v1",
  "arbiter_results_ack_guard_v1"
];
var MAX_CLOUD_SETTINGS_BYTES = 256 * 1024;
var MAX_CLOUD_LIST = 500;
var MAX_CLOUD_REVISIONS = 200;
var cloudSchemaPromises = /* @__PURE__ */ new WeakMap();
var arbiterSchemaPromises = /* @__PURE__ */ new WeakMap();
function resetStorageCaches() {
  defaultB2Client.resetCaches();
  resetSnapshotCache();
  resetStorageMetrics();
}
var worker_default = {
  async fetch(request, env, ctx) {
    try {
      const response = await route(request, env, ctx);
      const origin = request.headers.get("Origin");
      if (origin && !response.headers.has("Access-Control-Allow-Origin") && isAllowedCorsOrigin(origin, env) && response.status !== 403) {
        const headers = new Headers(response.headers);
        headers.set("Access-Control-Allow-Origin", origin.trim());
        headers.set("Access-Control-Allow-Credentials", "true");
        headers.set("Access-Control-Expose-Headers", "Retry-After, Server-Timing");
        headers.set("Vary", "Origin");
        return new Response(response.body, {
          status: response.status,
          statusText: response.statusText,
          headers
        });
      }
      return response;
    } catch (error) {
      console.error("Hub API error", error?.code || error?.name || "error");
      if (error instanceof ApiError || error instanceof StorageError || error && Number.isInteger(error.status) && typeof error.code === "string") {
        const extraHeaders = { "Cache-Control": PRIVATE_NO_STORE };
        if (error.retryAfter != null) {
          extraHeaders["Retry-After"] = String(error.retryAfter);
        }
        return json(
          request,
          {
            ok: false,
            error: error.code,
            message: error.message,
            ...error.classification ? { classification: error.classification } : {}
          },
          error.status,
          extraHeaders,
          env
        );
      }
      return json(
        request,
        {
          ok: false,
          error: "internal_error"
        },
        500,
        { "Cache-Control": PRIVATE_NO_STORE },
        env
      );
    }
  },
  async scheduled(_event, env, ctx) {
    const task = (async () => {
      try {
        await ensureCloudSchema(env);
        await processReplicaRepairBatch(env, { limit: 15 });
      } catch (error) {
        console.error("Scheduled repair error", error?.code || "repair_failed");
      }
    })();
    if (ctx && typeof ctx.waitUntil === "function") {
      ctx.waitUntil(task);
    } else {
      await task;
    }
  }
};
var ApiError = class extends Error {
  constructor(status, code, message) {
    super(message || code);
    this.status = status;
    this.code = code;
  }
};
async function route(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (request.method === "OPTIONS") {
    return buildPreflightResponse(request, env);
  }
  enforceOriginPolicy(request, env);
  if (request.method === "GET" && path === "/api/auth/config") {
    return handleAuthConfig(request, env, (req, body, status, headers) => json(req, body, status, headers, env));
  }
  if (request.method === "POST" && path === "/api/auth/google") {
    return handleGoogleAuth(request, env, (req, body, status, headers) => json(req, body, status, headers, env));
  }
  if (request.method === "GET" && path === "/api/auth/me") {
    return handleAuthMe(request, env, (req, body, status, headers) => json(req, body, status, headers, env));
  }
  if (request.method === "POST" && path === "/api/auth/logout") {
    return handleLogout(request, env, (req, body, status, headers) => json(req, body, status, headers, env));
  }
  if (request.method === "POST" && path === "/api/auth/bridge-token") {
    return handleBridgeToken(request, env, (req, body, status, headers) => json(req, body, status, headers, env));
  }
  if (request.method === "POST" && path === "/api/auth/link-organizer") {
    return handleLinkOrganizer(
      request,
      env,
      (req, body, status, headers) => json(req, body, status, headers, env),
      authenticateOrganizerToken,
      ensureCloudSchema
    );
  }
  if (request.method === "GET" && path === "/api/auth/desktop-tokens") {
    return handleListDesktopTokens(request, env, (req, body, status, headers) => json(req, body, status, headers, env));
  }
  if (request.method === "POST" && path === "/api/auth/desktop-tokens") {
    return handleCreateDesktopToken(request, env, (req, body, status, headers) => json(req, body, status, headers, env));
  }
  const desktopTokenDeleteMatch = path.match(/^\/api\/auth\/desktop-tokens\/([^/]+)$/);
  if (request.method === "DELETE" && desktopTokenDeleteMatch) {
    return handleRevokeDesktopToken(
      request,
      env,
      (req, body, status, headers) => json(req, body, status, headers, env),
      decodeURIComponent(desktopTokenDeleteMatch[1])
    );
  }
  if (request.method === "GET" && path === "/api/v1/health") {
    return health(request, env);
  }
  const fideRelayMatch = path.match(
    /^\/api\/v1\/fide\/(standard_rating_list\.zip|rapid_rating_list\.zip|blitz_rating_list\.zip)$/
  );
  if ((request.method === "GET" || request.method === "HEAD") && fideRelayMatch) {
    return proxyOfficialFideArchive(request, env, fideRelayMatch[1]);
  }
  if (request.method === "GET" && path === "/api/v1/fide/search") {
    return searchOfficialFideDirectory(request, env, url);
  }
  if (request.method === "POST" && path === "/api/v1/admin/organizers") {
    return createOrganizerBeta(request, env);
  }
  const organizerCredentialRevokeMatch = path.match(
    /^\/api\/v1\/admin\/organizer-credentials\/([^/]+)\/revoke$/
  );
  if (request.method === "POST" && organizerCredentialRevokeMatch) {
    return revokeOrganizerCredential(
      request,
      env,
      decodeURIComponent(organizerCredentialRevokeMatch[1])
    );
  }
  if (request.method === "GET" && path === "/api/v1/admin/token-registry") {
    return listAdminTokenRegistry(request, env);
  }
  if (request.method === "GET" && path === "/api/v1/admin/storage/status") {
    return getAdminStorageStatus(request, env);
  }
  if (request.method === "POST" && path === "/api/v1/admin/storage/probe") {
    return runAdminStorageProbe(request, env);
  }
  if (request.method === "POST" && path === "/api/v1/admin/storage/repair") {
    return runAdminStorageRepair(request, env);
  }
  if (request.method === "POST" && path === "/api/v1/admin/storage/backfill") {
    return runAdminStorageBackfill(request, env);
  }
  if (request.method === "POST" && path === "/api/v1/admin/participant-tokens") {
    return createParticipantAccessToken(request, env);
  }
  let participantMatch = path.match(
    /^\/api\/v1\/admin\/participant-tokens\/([^/]+)\/revoke$/
  );
  if (request.method === "POST" && participantMatch) {
    return revokeParticipantAccessToken(
      request,
      env,
      decodeURIComponent(participantMatch[1])
    );
  }
  if (request.method === "GET" && path === "/api/v1/participant/me") {
    return getParticipantMe(request, env);
  }
  if (request.method === "GET" && path === "/api/v1/organizer/me") {
    return getOrganizerMe(request, env);
  }
  if (request.method === "GET" && path === "/api/v1/team-capabilities") {
    return json(request, { ok: true, snapshotSchema: TEAM_SCHEMA, metadataVersion: 1 }, 200, { "Cache-Control": "no-store" });
  }
  if (request.method === "POST" && path === "/api/v1/organizer/team-tournaments") {
    return createOrganizerTournament(request, env, true);
  }
  if (request.method === "GET" && path === "/api/v1/organizer/tournaments") {
    return listOrganizerTournaments(request, env);
  }
  if (request.method === "POST" && path === "/api/v1/organizer/tournaments") {
    return createOrganizerTournament(request, env);
  }
  let organizerTournamentMatch = path.match(
    /^\/api\/v1\/organizer\/tournaments\/([^/]+)\/snapshot$/
  );
  if (request.method === "PUT" && organizerTournamentMatch) {
    return publishSnapshot(
      request,
      env,
      decodeURIComponent(organizerTournamentMatch[1]),
      "organizer",
      ctx
    );
  }
  organizerTournamentMatch = path.match(
    /^\/api\/v1\/organizer\/tournaments\/([^/]+)\/regulations-file$/
  );
  if (request.method === "POST" && organizerTournamentMatch) {
    return uploadRegulationsFile(
      request,
      env,
      decodeURIComponent(organizerTournamentMatch[1]),
      "organizer"
    );
  }
  organizerTournamentMatch = path.match(
    /^\/api\/v1\/organizer\/tournaments\/([^/]+)\/restore$/
  );
  if (request.method === "POST" && organizerTournamentMatch) {
    return restoreTournament(
      request,
      env,
      decodeURIComponent(organizerTournamentMatch[1]),
      "organizer",
      ctx
    );
  }
  organizerTournamentMatch = path.match(
    /^\/api\/v1\/organizer\/tournaments\/([^/]+)$/
  );
  if (request.method === "DELETE" && organizerTournamentMatch) {
    return deleteTournament(
      request,
      env,
      decodeURIComponent(organizerTournamentMatch[1]),
      "organizer",
      ctx
    );
  }
  if (request.method === "POST" && path === "/api/v1/tournaments") {
    return createTournament(request, env);
  }
  let match = path.match(
    /^\/api\/v1\/tournaments\/([^/]+)\/snapshot$/
  );
  if (request.method === "PUT" && match) {
    return publishSnapshot(
      request,
      env,
      decodeURIComponent(match[1]),
      "managed",
      ctx
    );
  }
  match = path.match(
    /^\/api\/v1\/tournaments\/([^/]+)\/regulations-file$/
  );
  if (request.method === "POST" && match) {
    return uploadRegulationsFile(
      request,
      env,
      decodeURIComponent(match[1])
    );
  }
  match = path.match(
    /^\/api\/v1\/tournaments\/([^/]+)\/restore$/
  );
  if (request.method === "POST" && match) {
    return restoreTournament(
      request,
      env,
      decodeURIComponent(match[1]),
      "managed",
      ctx
    );
  }
  match = path.match(
    /^\/api\/v1\/tournaments\/([^/]+)$/
  );
  if (request.method === "DELETE" && match) {
    return deleteTournament(
      request,
      env,
      decodeURIComponent(match[1]),
      "managed",
      ctx
    );
  }
  if (request.method === "GET" && path === "/api/v1/cloud/workspace") {
    return getCloudWorkspace(request, env);
  }
  if (request.method === "GET" && path === "/api/v1/cloud/settings") {
    return getCloudSettings(request, env);
  }
  if (request.method === "PUT" && path === "/api/v1/cloud/settings") {
    return putCloudSettings(request, env);
  }
  if (request.method === "GET" && path === "/api/v1/cloud/tournaments") {
    return listCloudTournaments(request, env);
  }
  if (request.method === "POST" && path === "/api/v1/cloud/tournaments") {
    return createCloudTournament(request, env);
  }
  const arbiterAccessMatch = path.match(
    /^\/api\/v1\/cloud\/tournaments\/([^/]+)\/arbiter-access$/
  );
  if (arbiterAccessMatch) {
    const tournamentId = decodeURIComponent(arbiterAccessMatch[1]);
    if (request.method === "GET") return organizerArbiterAccessStatus(request, env, tournamentId);
    if (request.method === "POST") return createOrganizerArbiterGrant(request, env, tournamentId);
    if (request.method === "DELETE") return revokeOrganizerArbiterGrant(request, env, tournamentId);
  }
  const arbiterResultsAckMatch = path.match(
    /^\/api\/v1\/cloud\/tournaments\/([^/]+)\/arbiter-results\/ack$/
  );
  if (request.method === "POST" && arbiterResultsAckMatch) {
    return acknowledgeOrganizerArbiterResults(
      request,
      env,
      decodeURIComponent(arbiterResultsAckMatch[1])
    );
  }
  const arbiterResultsMatch = path.match(
    /^\/api\/v1\/cloud\/tournaments\/([^/]+)\/arbiter-results$/
  );
  if (request.method === "GET" && arbiterResultsMatch) {
    return listOrganizerArbiterResults(
      request,
      env,
      decodeURIComponent(arbiterResultsMatch[1])
    );
  }
  if (request.method === "POST" && path === "/api/v1/arbiter/join") {
    return joinTournamentAsArbiter(request, env);
  }
  if (request.method === "GET" && path === "/api/v1/arbiter/tournament") {
    return getArbiterTournament(request, env);
  }
  if (request.method === "POST" && path === "/api/v1/arbiter/results") {
    return submitArbiterResult(request, env);
  }
  if (request.method === "GET" && path === "/api/v1/cloud/tournaments/archived") {
    return listArchivedCloudTournaments(request, env);
  }
  let cloudMatch = path.match(
    /^\/api\/v1\/cloud\/tournaments\/([^/]+)\/snapshot$/
  );
  if (request.method === "GET" && cloudMatch) {
    return getCloudCurrentSnapshot(
      request,
      env,
      decodeURIComponent(cloudMatch[1])
    );
  }
  if (request.method === "PUT" && cloudMatch) {
    return putCloudSnapshot(
      request,
      env,
      decodeURIComponent(cloudMatch[1])
    );
  }
  cloudMatch = path.match(
    /^\/api\/v1\/cloud\/tournaments\/([^/]+)\/revisions$/
  );
  if (request.method === "GET" && cloudMatch) {
    return listCloudRevisions(
      request,
      env,
      decodeURIComponent(cloudMatch[1])
    );
  }
  cloudMatch = path.match(
    /^\/api\/v1\/cloud\/tournaments\/([^/]+)\/revisions\/(\d+)$/
  );
  if (request.method === "GET" && cloudMatch) {
    return getCloudRevisionSnapshot(
      request,
      env,
      decodeURIComponent(cloudMatch[1]),
      Number(cloudMatch[2])
    );
  }
  cloudMatch = path.match(
    /^\/api\/v1\/cloud\/tournaments\/([^/]+)\/restore\/(\d+)$/
  );
  if (request.method === "POST" && cloudMatch) {
    return restoreCloudRevision(
      request,
      env,
      decodeURIComponent(cloudMatch[1]),
      Number(cloudMatch[2])
    );
  }
  cloudMatch = path.match(
    /^\/api\/v1\/cloud\/tournaments\/([^/]+)\/restore$/
  );
  if (request.method === "POST" && cloudMatch) {
    return restoreArchivedCloudTournament(
      request,
      env,
      decodeURIComponent(cloudMatch[1])
    );
  }
  cloudMatch = path.match(
    /^\/api\/v1\/cloud\/tournaments\/([^/]+)$/
  );
  if (request.method === "GET" && cloudMatch) {
    return getCloudTournament(
      request,
      env,
      decodeURIComponent(cloudMatch[1])
    );
  }
  if (request.method === "DELETE" && cloudMatch) {
    return deleteCloudTournamentPermanently(
      request,
      env,
      decodeURIComponent(cloudMatch[1])
    );
  }
  const teamPage = path.match(/^\/api\/v1\/public\/team-tournaments\/([^/]+)$/);
  if (request.method === "GET" && teamPage) {
    return getPublicTournament(request, env, decodeURIComponent(teamPage[1]), true);
  }
  if (request.method === "GET" && path === "/api/v1/public/tournaments") {
    return withPublicEdgeCache(request, env, ctx, () => listPublicTournaments(request, env));
  }
  match = path.match(
    /^\/api\/v1\/public\/tournaments\/([^/]+)\/regulations-file$/
  );
  if (request.method === "GET" && match) {
    return withPublicEdgeCache(
      request,
      env,
      ctx,
      () => getPublicRegulationsFile(request, env, decodeURIComponent(match[1]))
    );
  }
  match = path.match(
    /^\/api\/v1\/public\/tournaments\/([^/]+)$/
  );
  if (request.method === "GET" && match) {
    return withPublicEdgeCache(
      request,
      env,
      ctx,
      () => getPublicTournament(request, env, decodeURIComponent(match[1]))
    );
  }
  return json(
    request,
    {
      ok: false,
      error: "not_found"
    },
    404
  );
}
async function ensureCloudSchema(env) {
  if (!env?.DB) {
    throw new ApiError(
      503,
      "cloud_db_unavailable",
      "Cloud Workspace database is unavailable."
    );
  }
  const existing = cloudSchemaPromises.get(env.DB);
  if (existing) return existing;
  const initPromise = (async () => {
    await env.DB.batch([
      env.DB.prepare(`
        CREATE TABLE IF NOT EXISTS cloud_tournaments (
          id TEXT PRIMARY KEY,
          organizer_id TEXT NOT NULL,
          user_id TEXT,
          local_key TEXT NOT NULL,
          name TEXT NOT NULL,
          current_revision INTEGER NOT NULL DEFAULT 0,
          current_checksum TEXT,
          current_object_key TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          archived_at TEXT,
          UNIQUE (organizer_id, local_key)
        )
      `),
      env.DB.prepare(`
        CREATE TABLE IF NOT EXISTS cloud_revisions (
          cloud_tournament_id TEXT NOT NULL,
          revision INTEGER NOT NULL,
          object_key TEXT NOT NULL,
          checksum TEXT NOT NULL,
          size_bytes INTEGER NOT NULL,
          created_at TEXT NOT NULL,
          client_version TEXT,
          device_id TEXT,
          device_label TEXT,
          reason TEXT NOT NULL DEFAULT 'sync',
          source_revision INTEGER,
          PRIMARY KEY (cloud_tournament_id, revision)
        )
      `),
      env.DB.prepare(`
        CREATE TABLE IF NOT EXISTS cloud_devices (
          organizer_id TEXT NOT NULL,
          device_id TEXT NOT NULL,
          label TEXT,
          created_at TEXT NOT NULL,
          last_seen_at TEXT NOT NULL,
          client_version TEXT,
          PRIMARY KEY (organizer_id, device_id)
        )
      `),
      env.DB.prepare(`
        CREATE TABLE IF NOT EXISTS cloud_settings (
          organizer_id TEXT PRIMARY KEY,
          revision INTEGER NOT NULL DEFAULT 0,
          checksum TEXT,
          payload_json TEXT NOT NULL DEFAULT '{}',
          updated_at TEXT,
          client_version TEXT,
          device_id TEXT,
          device_label TEXT
        )
      `),
      env.DB.prepare(`
        CREATE TABLE IF NOT EXISTS cloud_tournament_fingerprints (
          cloud_tournament_id TEXT PRIMARY KEY,
          revision INTEGER NOT NULL,
          content_fingerprint TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )
      `),
      env.DB.prepare(`
        CREATE TABLE IF NOT EXISTS cloud_object_replicas (
          object_key TEXT PRIMARY KEY,
          cloud_tournament_id TEXT NOT NULL,
          revision INTEGER NOT NULL,
          checksum TEXT NOT NULL,
          size_bytes INTEGER NOT NULL,
          b2_state TEXT NOT NULL,
          r2_state TEXT NOT NULL,
          b2_verified_at TEXT,
          r2_verified_at TEXT,
          updated_at TEXT NOT NULL
        )
      `),
      env.DB.prepare(`
        CREATE TABLE IF NOT EXISTS cloud_replica_repair_queue (
          id TEXT PRIMARY KEY,
          object_key TEXT NOT NULL,
          cloud_tournament_id TEXT NOT NULL,
          revision INTEGER NOT NULL,
          checksum TEXT NOT NULL,
          target_backend TEXT NOT NULL,
          action TEXT NOT NULL DEFAULT 'copy',
          status TEXT NOT NULL DEFAULT 'pending',
          attempts INTEGER NOT NULL DEFAULT 0,
          next_attempt_at TEXT NOT NULL,
          lease_owner TEXT,
          lease_expires_at TEXT,
          last_error_code TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )
      `),
      env.DB.prepare(`
        CREATE TABLE IF NOT EXISTS cloud_deleted_tournaments (
          tournament_id TEXT PRIMARY KEY,
          organizer_id TEXT NOT NULL,
          deleted_at TEXT NOT NULL
        )
      `)
    ]);
    await env.DB.batch([
      env.DB.prepare(`
        CREATE INDEX IF NOT EXISTS idx_cloud_tournaments_organizer_updated
        ON cloud_tournaments (organizer_id, updated_at DESC)
      `),
      env.DB.prepare(`
        CREATE INDEX IF NOT EXISTS idx_cloud_revisions_tournament_created
        ON cloud_revisions (cloud_tournament_id, created_at DESC)
      `),
      env.DB.prepare(`
        CREATE INDEX IF NOT EXISTS idx_cloud_object_replicas_tournament
        ON cloud_object_replicas (cloud_tournament_id, revision DESC)
      `),
      env.DB.prepare(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_cloud_repair_unique
        ON cloud_replica_repair_queue (object_key, target_backend, action)
      `),
      env.DB.prepare(`
        CREATE INDEX IF NOT EXISTS idx_cloud_repair_due
        ON cloud_replica_repair_queue (status, next_attempt_at)
      `)
    ]);
  })();
  cloudSchemaPromises.set(env.DB, initPromise);
  try {
    await initPromise;
  } catch (error) {
    cloudSchemaPromises.delete(env.DB);
    throw error;
  }
}
function cloudId(value) {
  const id = String(value || "").trim();
  if (!/^cloud_[a-f0-9]{32}$/i.test(id)) {
    throw new ApiError(
      400,
      "invalid_cloud_tournament_id",
      "Invalid Cloud Workspace tournament ID."
    );
  }
  return id;
}
function cloudDeviceId(value) {
  const id = String(value || "").trim();
  if (!id) return "";
  if (!/^[A-Za-z0-9._:-]{8,160}$/.test(id)) {
    throw new ApiError(
      400,
      "invalid_cloud_device_id",
      "Cloud device ID is invalid."
    );
  }
  return id;
}
async function touchCloudDevice(env, organizer, body, request) {
  const deviceId = cloudDeviceId(body?.deviceId);
  if (!deviceId) return;
  const label = optionalText(body?.deviceLabel, 160);
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const clientVersion = clientVersionFromRequest(request);
  await env.DB.prepare(`
    INSERT INTO cloud_devices (
      organizer_id,
      device_id,
      label,
      created_at,
      last_seen_at,
      client_version
    )
    VALUES (?, ?, ?, ?, ?, ?)

    ON CONFLICT (organizer_id, device_id)
    DO UPDATE SET
      label = excluded.label,
      last_seen_at = excluded.last_seen_at,
      client_version = excluded.client_version
  `).bind(
    organizer.organizer_id,
    deviceId,
    label,
    now,
    now,
    clientVersion
  ).run();
}
async function cloudTournamentForOrganizer(env, organizerId, tournamentId, userId = null) {
  await ensureCloudSchema(env);
  const id = cloudId(tournamentId);
  const row = await env.DB.prepare(`
    SELECT
      id,
      organizer_id,
      user_id,
      local_key,
      name,
      current_revision,
      current_checksum,
      current_object_key,
      created_at,
      updated_at,
      archived_at
    FROM cloud_tournaments
    WHERE id = ? AND organizer_id = ?
    LIMIT 1
  `).bind(id, organizerId).first();
  if (!row || row.user_id && userId && !timingSafeEqual(String(row.user_id), String(userId))) {
    throw new ApiError(
      404,
      "cloud_tournament_not_found",
      "Cloud tournament was not found for this organizer."
    );
  }
  return row;
}
function cloudTournamentRecord(row) {
  return {
    id: row.id,
    localKey: row.local_key,
    name: row.name,
    revision: Math.max(0, Number(row.current_revision || 0)),
    checksum: row.current_checksum || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    archived: !!row.archived_at,
    archivedAt: row.archived_at || null
  };
}
async function getCloudWorkspace(request, env) {
  const organizer = await organizerFromBearer(request, env);
  await ensureCloudSchema(env);
  const counts = await env.DB.prepare(`
    SELECT
      COUNT(*) AS tournament_count,
      COALESCE(SUM(current_revision), 0) AS revision_count
    FROM cloud_tournaments
    WHERE organizer_id = ? AND archived_at IS NULL
  `).bind(organizer.organizer_id).first();
  const devices = await env.DB.prepare(`
    SELECT
      device_id,
      label,
      created_at,
      last_seen_at,
      client_version
    FROM cloud_devices
    WHERE organizer_id = ?
    ORDER BY last_seen_at DESC
    LIMIT 50
  `).bind(organizer.organizer_id).all();
  return json(
    request,
    {
      ok: true,
      private: true,
      publicHubPublication: false,
      organizer: {
        id: organizer.organizer_id,
        displayName: organizer.display_name,
        credentialId: organizer.credential_id,
        label: organizer.label
      },
      storage: {
        tournamentCount: Number(counts?.tournament_count || 0),
        revisionCount: Number(counts?.revision_count || 0)
      },
      devices: (devices?.results || []).map((row) => ({
        id: row.device_id,
        label: row.label || "",
        createdAt: row.created_at,
        lastSeenAt: row.last_seen_at,
        clientVersion: row.client_version || ""
      }))
    },
    200,
    { "Cache-Control": "no-store" }
  );
}
function validateCloudSettingsPayload(settings) {
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
    throw new ApiError(
      400,
      "invalid_cloud_settings",
      "Cloud settings must be a JSON object."
    );
  }
  const clean = JSON.parse(
    JSON.stringify(settings)
  );
  const serialized = JSON.stringify(clean);
  const lowered = serialized.toLowerCase();
  for (const forbidden of [
    "telegramtoken",
    "bot_token",
    "password",
    "application_key",
    "b2_application_key",
    "hub_beta_create_key"
  ]) {
    if (lowered.includes(
      `"${forbidden}"`
    )) {
      throw new ApiError(
        400,
        "cloud_settings_contains_secret",
        "Cloud settings contain a forbidden credential field."
      );
    }
  }
  return clean;
}
async function getCloudSettings(request, env) {
  const organizer = await organizerFromBearer(request, env);
  await ensureCloudSchema(env);
  const row = await env.DB.prepare(`
    SELECT
      organizer_id,
      revision,
      checksum,
      payload_json,
      updated_at,
      client_version,
      device_id,
      device_label
    FROM cloud_settings
    WHERE organizer_id = ?
    LIMIT 1
  `).bind(organizer.organizer_id).first();
  let settings = {};
  if (row?.payload_json) {
    try {
      settings = JSON.parse(row.payload_json);
    } catch {
      settings = {};
    }
  }
  return json(
    request,
    {
      ok: true,
      private: true,
      organizer: {
        id: organizer.organizer_id,
        displayName: organizer.display_name
      },
      revision: Math.max(
        0,
        Number(row?.revision || 0)
      ),
      checksum: row?.checksum || null,
      updatedAt: row?.updated_at || null,
      clientVersion: row?.client_version || "",
      deviceId: row?.device_id || "",
      deviceLabel: row?.device_label || "",
      settings
    },
    200,
    { "Cache-Control": "no-store" }
  );
}
async function putCloudSettings(request, env) {
  const organizer = await organizerFromBearer(request, env);
  await ensureCloudSchema(env);
  const body = await readJson(
    request,
    MAX_CLOUD_SETTINGS_BYTES + 32 * 1024
  );
  const settings = validateCloudSettingsPayload(
    body?.settings
  );
  const serialized = JSON.stringify(settings);
  const bytes = encodeUtf8(serialized);
  if (bytes.byteLength > MAX_CLOUD_SETTINGS_BYTES) {
    throw new ApiError(
      413,
      "cloud_settings_too_large",
      "Cloud settings exceed the 256 KiB limit."
    );
  }
  const checksum = await sha256Hex2(bytes);
  const expectedRevision = integerInRange(
    body?.baseRevision ?? request.headers.get("X-Expected-Revision") ?? 0,
    0,
    2147483647,
    0
  );
  const row = await env.DB.prepare(`
    SELECT
      revision,
      checksum,
      payload_json,
      updated_at
    FROM cloud_settings
    WHERE organizer_id = ?
    LIMIT 1
  `).bind(organizer.organizer_id).first();
  const currentRevision = Math.max(
    0,
    Number(row?.revision || 0)
  );
  if (row?.checksum && timingSafeEqual(
    String(row.checksum),
    checksum
  )) {
    await touchCloudDevice(
      env,
      organizer,
      body,
      request
    );
    return json(
      request,
      {
        ok: true,
        private: true,
        unchanged: true,
        revision: currentRevision,
        checksum,
        updatedAt: row.updated_at || null
      },
      200,
      { "Cache-Control": "no-store" }
    );
  }
  if (expectedRevision !== currentRevision) {
    return json(
      request,
      {
        ok: false,
        error: "cloud_settings_revision_conflict",
        message: "Organizer settings changed on another device. No settings were overwritten.",
        currentRevision,
        expectedRevision
      },
      409,
      { "Cache-Control": "no-store" }
    );
  }
  const nextRevision = currentRevision + 1;
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const result = await env.DB.prepare(`
    INSERT INTO cloud_settings (
      organizer_id,
      revision,
      checksum,
      payload_json,
      updated_at,
      client_version,
      device_id,
      device_label
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)

    ON CONFLICT(organizer_id)
    DO UPDATE SET
      revision = excluded.revision,
      checksum = excluded.checksum,
      payload_json = excluded.payload_json,
      updated_at = excluded.updated_at,
      client_version = excluded.client_version,
      device_id = excluded.device_id,
      device_label = excluded.device_label

    WHERE
      cloud_settings.revision = ?
  `).bind(
    organizer.organizer_id,
    nextRevision,
    checksum,
    serialized,
    now,
    clientVersionFromRequest(request),
    cloudDeviceId(body?.deviceId) || null,
    optionalText(body?.deviceLabel, 160),
    currentRevision
  ).run();
  if (Number(
    result?.meta?.changes || 0
  ) !== 1) {
    throw new ApiError(
      409,
      "cloud_settings_revision_conflict",
      "Organizer settings changed while this update was being stored. No settings were overwritten."
    );
  }
  await touchCloudDevice(
    env,
    organizer,
    body,
    request
  );
  return json(
    request,
    {
      ok: true,
      private: true,
      unchanged: false,
      revision: nextRevision,
      previousRevision: currentRevision || null,
      checksum,
      updatedAt: now
    },
    201,
    { "Cache-Control": "no-store" }
  );
}
async function listCloudTournaments(request, env) {
  const organizer = await organizerFromBearer(request, env);
  await ensureCloudSchema(env);
  const result = await env.DB.prepare(`
    SELECT
      id,
      organizer_id,
      local_key,
      name,
      current_revision,
      current_checksum,
      current_object_key,
      created_at,
      updated_at,
      archived_at
    FROM cloud_tournaments
    WHERE
      organizer_id = ?
      AND archived_at IS NULL
    ORDER BY updated_at DESC
    LIMIT ?
  `).bind(
    organizer.organizer_id,
    MAX_CLOUD_LIST
  ).all();
  return json(
    request,
    {
      ok: true,
      private: true,
      organizer: {
        id: organizer.organizer_id,
        displayName: organizer.display_name
      },
      tournaments: (result?.results || []).map(cloudTournamentRecord)
    },
    200,
    { "Cache-Control": "no-store" }
  );
}
async function listArchivedCloudTournaments(request, env) {
  const organizer = await organizerFromBearer(request, env);
  await ensureCloudSchema(env);
  const result = await env.DB.prepare(`
    SELECT
      id,
      organizer_id,
      local_key,
      name,
      current_revision,
      current_checksum,
      current_object_key,
      created_at,
      updated_at,
      archived_at
    FROM cloud_tournaments
    WHERE
      organizer_id = ?
      AND archived_at IS NOT NULL
    ORDER BY archived_at DESC
    LIMIT ?
  `).bind(organizer.organizer_id, MAX_CLOUD_LIST).all();
  return json(
    request,
    {
      ok: true,
      private: true,
      archived: true,
      organizer: {
        id: organizer.organizer_id,
        displayName: organizer.display_name
      },
      tournaments: (result?.results || []).map(cloudTournamentRecord)
    },
    200,
    { "Cache-Control": "no-store" }
  );
}
var ARBITER_ALLOWED_RESULTS = /* @__PURE__ */ new Set(["1 - 0", "\xBD - \xBD", "0 - 1", "1F - 0F", "0F - 1F", "0F - 0F", "-"]);
var ARBITER_ADMIN_ENTRY_TYPES = /* @__PURE__ */ new Set([
  "PAB",
  "REQUESTED_BYE",
  "ZERO_POINT_BYE",
  "UNPAIRED",
  "ABSENT",
  "WITHDRAWN"
]);
function arbiterText(value) {
  return value == null ? "" : String(value).trim();
}
function arbiterIsoNow() {
  return (/* @__PURE__ */ new Date()).toISOString();
}
function arbiterRandomToken(prefix) {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const token = btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  return `${prefix}${token}`;
}
async function arbiterHash(value) {
  const encoded = new TextEncoder().encode(String(value));
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function arbiterJsonBody(request) {
  return readJsonStreamed(request, MAX_ARBITER_BYTES, { requireObject: true });
}
async function ensureArbiterAccessSchema(env) {
  await ensureCloudSchema(env);
  const existing = arbiterSchemaPromises.get(env.DB);
  if (existing) return existing;
  const initPromise = (async () => {
    await env.DB.batch([
      env.DB.prepare(`
        CREATE TABLE IF NOT EXISTS cloud_arbiter_grants (
          id TEXT PRIMARY KEY,
          tournament_id TEXT NOT NULL,
          organizer_id TEXT NOT NULL,
          access_code_hash TEXT NOT NULL UNIQUE,
          created_at TEXT NOT NULL,
          last_used_at TEXT,
          revoked_at TEXT
        )
      `),
      env.DB.prepare(`
        CREATE TABLE IF NOT EXISTS cloud_arbiter_sessions (
          id TEXT PRIMARY KEY,
          grant_id TEXT NOT NULL,
          tournament_id TEXT NOT NULL,
          organizer_id TEXT NOT NULL,
          name TEXT NOT NULL,
          device_id TEXT NOT NULL,
          token_hash TEXT NOT NULL UNIQUE,
          created_at TEXT NOT NULL,
          last_seen_at TEXT NOT NULL,
          last_submit_at TEXT,
          revoked_at TEXT
        )
      `),
      env.DB.prepare(`
        CREATE TABLE IF NOT EXISTS cloud_arbiter_results (
          id TEXT PRIMARY KEY,
          tournament_id TEXT NOT NULL,
          organizer_id TEXT NOT NULL,
          session_id TEXT NOT NULL,
          arbiter_name TEXT NOT NULL,
          round_number INTEGER NOT NULL,
          board_number INTEGER NOT NULL,
          white_key TEXT NOT NULL,
          black_key TEXT NOT NULL,
          result TEXT NOT NULL,
          base_revision INTEGER NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          acknowledged_at TEXT
        )
      `)
    ]);
    await env.DB.batch([
      env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_cloud_arbiter_grants_tournament ON cloud_arbiter_grants(tournament_id, organizer_id, revoked_at)`),
      env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_cloud_arbiter_sessions_grant ON cloud_arbiter_sessions(grant_id, revoked_at)`),
      env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_cloud_arbiter_sessions_token ON cloud_arbiter_sessions(token_hash)`),
      env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_cloud_arbiter_results_pending ON cloud_arbiter_results(tournament_id, acknowledged_at, round_number, board_number)`)
    ]);
  })();
  arbiterSchemaPromises.set(env.DB, initPromise);
  try {
    await initPromise;
  } catch (error) {
    arbiterSchemaPromises.delete(env.DB);
    throw error;
  }
}
function arbiterSessionSummary(row) {
  const lastSeenAt = arbiterText(row?.last_seen_at);
  const lastSeen = Date.parse(lastSeenAt);
  return {
    id: arbiterText(row?.id),
    name: arbiterText(row?.name),
    deviceId: arbiterText(row?.device_id),
    createdAt: arbiterText(row?.created_at),
    lastSeenAt,
    lastSubmitAt: arbiterText(row?.last_submit_at),
    online: Number.isFinite(lastSeen) && Date.now() - lastSeen <= 3e4
  };
}
function arbiterSubmissionRecord(row) {
  return {
    id: arbiterText(row?.id),
    tournamentId: arbiterText(row?.tournament_id),
    round: Number(row?.round_number || 0),
    board: Number(row?.board_number || 0),
    whiteKey: arbiterText(row?.white_key),
    blackKey: arbiterText(row?.black_key),
    result: arbiterText(row?.result),
    baseRevision: Number(row?.base_revision || 0),
    sessionId: arbiterText(row?.session_id),
    arbiterName: arbiterText(row?.arbiter_name),
    createdAt: arbiterText(row?.created_at),
    updatedAt: arbiterText(row?.updated_at)
  };
}
async function activeOrganizerArbiterGrant(env, organizerId, tournamentId) {
  return env.DB.prepare(`
    SELECT *
    FROM cloud_arbiter_grants
    WHERE tournament_id = ? AND organizer_id = ? AND revoked_at IS NULL
    ORDER BY created_at DESC
    LIMIT 1
  `).bind(tournamentId, organizerId).first();
}
async function buildOrganizerArbiterStatus(env, organizerId, tournamentId) {
  const grant = await activeOrganizerArbiterGrant(env, organizerId, tournamentId);
  let sessions = [];
  if (grant) {
    const result = await env.DB.prepare(`
      SELECT *
      FROM cloud_arbiter_sessions
      WHERE grant_id = ? AND tournament_id = ? AND organizer_id = ? AND revoked_at IS NULL
      ORDER BY last_seen_at DESC
      LIMIT 100
    `).bind(grant.id, tournamentId, organizerId).all();
    sessions = (result?.results || []).map(arbiterSessionSummary);
  }
  const pendingRow = await env.DB.prepare(`
    SELECT COUNT(*) AS count
    FROM cloud_arbiter_results
    WHERE tournament_id = ? AND organizer_id = ? AND acknowledged_at IS NULL
  `).bind(tournamentId, organizerId).first();
  return {
    ok: true,
    tournamentId,
    grant: grant ? {
      id: arbiterText(grant.id),
      createdAt: arbiterText(grant.created_at),
      lastUsedAt: arbiterText(grant.last_used_at)
    } : null,
    sessions,
    pendingResults: Number(pendingRow?.count || 0)
  };
}
async function organizerArbiterAccessStatus(request, env, tournamentId) {
  const organizer = await organizerFromBearer(request, env);
  await ensureArbiterAccessSchema(env);
  const row = await cloudTournamentForOrganizer(env, organizer.organizer_id, tournamentId, organizer.user_id);
  if (row.archived_at) throw new ApiError(409, "arbiter_tournament_archived", "Arbiter Access is unavailable for an archived tournament.");
  return json(request, await buildOrganizerArbiterStatus(env, organizer.organizer_id, row.id), 200, { "Cache-Control": "no-store" });
}
async function createOrganizerArbiterGrant(request, env, tournamentId) {
  const organizer = await organizerFromBearer(request, env);
  await ensureArbiterAccessSchema(env);
  const row = await cloudTournamentForOrganizer(env, organizer.organizer_id, tournamentId, organizer.user_id);
  if (row.archived_at) throw new ApiError(409, "arbiter_tournament_archived", "Arbiter Access is unavailable for an archived tournament.");
  const now = arbiterIsoNow();
  const accessCode = arbiterRandomToken("arb_");
  const accessHash = await arbiterHash(accessCode);
  const grantId = `arb-grant:${crypto.randomUUID()}`;
  const oldGrants = await env.DB.prepare(`
    SELECT id FROM cloud_arbiter_grants
    WHERE tournament_id = ? AND organizer_id = ? AND revoked_at IS NULL
  `).bind(row.id, organizer.organizer_id).all();
  const statements = [];
  for (const old of oldGrants?.results || []) {
    statements.push(env.DB.prepare(`UPDATE cloud_arbiter_grants SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL`).bind(now, old.id));
    statements.push(env.DB.prepare(`UPDATE cloud_arbiter_sessions SET revoked_at = ? WHERE grant_id = ? AND revoked_at IS NULL`).bind(now, old.id));
  }
  statements.push(env.DB.prepare(`
    INSERT INTO cloud_arbiter_grants (id, tournament_id, organizer_id, access_code_hash, created_at, last_used_at, revoked_at)
    VALUES (?, ?, ?, ?, ?, NULL, NULL)
  `).bind(grantId, row.id, organizer.organizer_id, accessHash, now));
  await env.DB.batch(statements);
  const origin = arbiterText(env.WEB_ORIGIN || "https://web.chess-publisher.org").replace(/\/+$/g, "") || "https://web.chess-publisher.org";
  const status = await buildOrganizerArbiterStatus(env, organizer.organizer_id, row.id);
  status.accessUrl = `${origin}/?arbiter=${encodeURIComponent(accessCode)}`;
  return json(request, status, 200, { "Cache-Control": "no-store" });
}
async function revokeOrganizerArbiterGrant(request, env, tournamentId) {
  const organizer = await organizerFromBearer(request, env);
  await ensureArbiterAccessSchema(env);
  const row = await cloudTournamentForOrganizer(env, organizer.organizer_id, tournamentId, organizer.user_id);
  const now = arbiterIsoNow();
  const grants = await env.DB.prepare(`
    SELECT id FROM cloud_arbiter_grants
    WHERE tournament_id = ? AND organizer_id = ? AND revoked_at IS NULL
  `).bind(row.id, organizer.organizer_id).all();
  const statements = [];
  for (const grant of grants?.results || []) {
    statements.push(env.DB.prepare(`UPDATE cloud_arbiter_grants SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL`).bind(now, grant.id));
    statements.push(env.DB.prepare(`UPDATE cloud_arbiter_sessions SET revoked_at = ? WHERE grant_id = ? AND revoked_at IS NULL`).bind(now, grant.id));
  }
  if (statements.length) await env.DB.batch(statements);
  return json(request, { ok: true, revoked: statements.length > 0, tournamentId: row.id }, 200, { "Cache-Control": "no-store" });
}
async function arbiterSessionFromBearer(request, env) {
  await ensureArbiterAccessSchema(env);
  const authorization = arbiterText(request.headers.get("Authorization"));
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match) throw new ApiError(401, "arbiter_session_required", "Arbiter session is required.");
  const tokenHash = await arbiterHash(match[1].trim());
  const session = await env.DB.prepare(`
    SELECT s.*, g.revoked_at AS grant_revoked_at
    FROM cloud_arbiter_sessions s
    JOIN cloud_arbiter_grants g ON g.id = s.grant_id
    WHERE s.token_hash = ? AND s.revoked_at IS NULL AND g.revoked_at IS NULL
    LIMIT 1
  `).bind(tokenHash).first();
  if (!session) throw new ApiError(401, "arbiter_session_invalid", "This Arbiter Access session is no longer valid.");
  return session;
}
async function joinTournamentAsArbiter(request, env) {
  await ensureArbiterAccessSchema(env);
  const body = await arbiterJsonBody(request);
  const accessCode = arbiterText(body.accessCode);
  const name = arbiterText(body.name).replace(/\s+/g, " ");
  const deviceId = arbiterText(body.deviceId);
  if (accessCode.length < 24) throw new ApiError(400, "arbiter_access_code_invalid", "The Arbiter Access link is invalid.");
  if (name.length < 2 || name.length > 80) throw new ApiError(400, "arbiter_name_invalid", "Enter an arbiter name between 2 and 80 characters.");
  if (!deviceId || deviceId.length > 180) throw new ApiError(400, "arbiter_device_invalid", "This device could not be registered for Arbiter Access.");
  const accessHash = await arbiterHash(accessCode);
  const grant = await env.DB.prepare(`
    SELECT * FROM cloud_arbiter_grants
    WHERE access_code_hash = ? AND revoked_at IS NULL
    LIMIT 1
  `).bind(accessHash).first();
  if (!grant) throw new ApiError(404, "arbiter_access_not_found", "This Arbiter Access QR code has expired or was revoked.");
  const tournament = await cloudTournamentForOrganizer(env, grant.organizer_id, grant.tournament_id);
  if (tournament.archived_at) throw new ApiError(409, "arbiter_tournament_archived", "This tournament is no longer available for Arbiter Access.");
  const now = arbiterIsoNow();
  const rawSessionToken = arbiterRandomToken("arb_sess_");
  const sessionHash = await arbiterHash(rawSessionToken);
  const existing = await env.DB.prepare(`
    SELECT * FROM cloud_arbiter_sessions
    WHERE grant_id = ? AND device_id = ? AND revoked_at IS NULL
    ORDER BY created_at DESC
    LIMIT 1
  `).bind(grant.id, deviceId).first();
  let sessionId;
  if (existing) {
    sessionId = existing.id;
    await env.DB.prepare(`
      UPDATE cloud_arbiter_sessions
      SET name = ?, token_hash = ?, last_seen_at = ?
      WHERE id = ? AND grant_id = ? AND revoked_at IS NULL
    `).bind(name, sessionHash, now, sessionId, grant.id).run();
  } else {
    sessionId = `arb-session:${crypto.randomUUID()}`;
    await env.DB.prepare(`
      INSERT INTO cloud_arbiter_sessions (
        id, grant_id, tournament_id, organizer_id, name, device_id, token_hash,
        created_at, last_seen_at, last_submit_at, revoked_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)
    `).bind(sessionId, grant.id, grant.tournament_id, grant.organizer_id, name, deviceId, sessionHash, now, now).run();
  }
  await env.DB.prepare(`UPDATE cloud_arbiter_grants SET last_used_at = ? WHERE id = ?`).bind(now, grant.id).run();
  return json(request, {
    ok: true,
    role: "arbiter",
    permissions: { pairings: true, results: true, publish: false },
    sessionToken: rawSessionToken,
    session: { id: sessionId, name },
    tournament: { id: tournament.id, name: tournament.name }
  }, 200, { "Cache-Control": "no-store" });
}
async function arbiterSnapshotObject(env, objectKey, expectedChecksum = null) {
  if (!objectKey) {
    throw new ApiError(
      409,
      "arbiter_snapshot_missing",
      "The organizer has not synchronized this tournament to Cloud yet."
    );
  }
  let snapshot = null;
  if (expectedChecksum && /^[a-f0-9]{64}$/.test(String(expectedChecksum))) {
    const store = createSnapshotStorageForEnv(env);
    const loaded = await store.readJsonExact({
      key: objectKey,
      checksum: String(expectedChecksum)
    });
    snapshot = loaded?.snapshot || null;
  } else {
    snapshot = await b2DownloadJson(env, objectKey);
  }
  if (!snapshot) {
    throw new ApiError(
      502,
      "arbiter_snapshot_missing",
      "The synchronized tournament snapshot is missing from Cloud storage."
    );
  }
  validateCloudSnapshot(snapshot);
  return snapshot;
}
function arbiterTournamentFromSnapshot(snapshot, fallbackName) {
  const tournaments = snapshot?.data?.tournaments;
  if (!tournaments || typeof tournaments !== "object") throw new ApiError(409, "arbiter_snapshot_invalid", "Cloud snapshot does not contain a tournament.");
  const keys = Object.keys(tournaments);
  const requested = arbiterText(snapshot?.data?.currentTournament || snapshot?.currentTournament || fallbackName);
  const key = requested && tournaments[requested] ? requested : keys[0];
  const tournament = key ? tournaments[key] : null;
  if (!tournament || typeof tournament !== "object") throw new ApiError(409, "arbiter_snapshot_invalid", "Cloud snapshot does not contain a tournament.");
  return tournament;
}
async function buildRestrictedArbiterTournament(env, row) {
  const snapshot = await arbiterSnapshotObject(env, row.current_object_key, row.current_checksum);
  const tournament = arbiterTournamentFromSnapshot(snapshot, row.name);
  const liveBoards = JSON.parse(JSON.stringify(tournament?.pairings?.liveBoards || {}));
  const players = Array.isArray(tournament?.players) ? tournament.players : [];
  return {
    id: row.id,
    name: arbiterText(tournament?.name || row.name || "Tournament"),
    revision: Math.max(0, Number(row.current_revision || 0)),
    round: arbiterText(tournament?.pairings?.round || ""),
    players: players.map((player) => ({
      localKey: arbiterText(player?.localKey),
      pairingNumber: Number(player?.pairingNumber || 0),
      name: arbiterText(player?.name),
      rating: Number(player?.rating || 0),
      fed: arbiterText(player?.fed),
      fideId: arbiterText(player?.fideId),
      title: arbiterText(player?.title)
    })),
    pairings: {
      liveBoards,
      finalizedRounds: tournament?.pairings?.finalizedRounds || {},
      roundStatus: tournament?.pairings?.roundStatus || {}
    }
  };
}
async function getArbiterTournament(request, env) {
  const session = await arbiterSessionFromBearer(request, env);
  const row = await cloudTournamentForOrganizer(env, session.organizer_id, session.tournament_id);
  if (row.archived_at) throw new ApiError(409, "arbiter_tournament_archived", "This tournament is no longer available for Arbiter Access.");
  const now = arbiterIsoNow();
  await env.DB.prepare(`UPDATE cloud_arbiter_sessions SET last_seen_at = ? WHERE id = ?`).bind(now, session.id).run();
  const conditional = new URL(request.url).searchParams;
  const knownId = conditional.get("knownTournamentId");
  const knownRevision = conditional.get("knownRevision");
  const cpKnownHeadRevision = Number(row.current_revision);
  if (knownId === row.id && row.current_object_key && Number.isSafeInteger(cpKnownHeadRevision) && cpKnownHeadRevision > 0 && knownRevision === String(cpKnownHeadRevision)) {
    return json(request, {
      ok: true,
      role: "arbiter",
      permissions: { pairings: true, results: true, publish: false },
      session: { id: session.id, name: session.name },
      unchanged: true,
      tournament: { id: row.id, revision: cpKnownHeadRevision }
    }, 200, { "Cache-Control": "no-store" });
  }
  const tournament = await buildRestrictedArbiterTournament(env, row);
  return json(request, {
    ok: true,
    role: "arbiter",
    permissions: { pairings: true, results: true, publish: false },
    session: { id: session.id, name: session.name },
    tournament
  }, 200, { "Cache-Control": "no-store" });
}
async function submitArbiterResult(request, env) {
  const session = await arbiterSessionFromBearer(request, env);
  const body = await arbiterJsonBody(request);
  const row = await cloudTournamentForOrganizer(env, session.organizer_id, session.tournament_id);
  if (row.archived_at) throw new ApiError(409, "arbiter_tournament_archived", "This tournament is no longer available for Arbiter Access.");
  const round = Number(body.round);
  const boardNumber = Number(body.board);
  const whiteKey = arbiterText(body.whiteKey);
  const blackKey = arbiterText(body.blackKey);
  const resultValue = arbiterText(body.result);
  const baseRevision = Number(body.baseRevision);
  const currentRevision = Math.max(0, Number(row.current_revision || 0));
  if (!Number.isInteger(round) || round < 1 || !Number.isInteger(boardNumber) || boardNumber < 1) {
    throw new ApiError(400, "arbiter_board_invalid", "Round and board must identify a valid pairing.");
  }
  if (!ARBITER_ALLOWED_RESULTS.has(resultValue)) {
    throw new ApiError(400, "arbiter_result_invalid", "Arbiter Access accepts the six supported results or Clear result.");
  }
  if (!Number.isInteger(baseRevision) || baseRevision !== currentRevision) {
    return json(request, {
      ok: false,
      error: "cloud_revision_conflict",
      message: "The organizer changed the tournament. The Arbiter \u2195 SYNC must reconcile before retrying this result.",
      currentRevision
    }, 409, { "Cache-Control": "no-store" });
  }
  const snapshot = await arbiterSnapshotObject(env, row.current_object_key, row.current_checksum);
  const tournament = arbiterTournamentFromSnapshot(snapshot, row.name);
  const roundKey = String(round);
  if (tournament?.pairings?.finalizedRounds?.[roundKey]) {
    throw new ApiError(409, "arbiter_round_finalized", `Round ${round} is finalized and read-only.`);
  }
  const boards = Array.isArray(tournament?.pairings?.liveBoards?.[roundKey]) ? tournament.pairings.liveBoards[roundKey] : [];
  const board = boards.find((item) => Number(item?.board || 0) === boardNumber);
  if (!board) throw new ApiError(404, "arbiter_board_not_found", "This board is not present in the current pairing.");
  if (arbiterText(board.whiteKey) !== whiteKey || arbiterText(board.blackKey) !== blackKey) {
    return json(request, {
      ok: false,
      error: "cloud_revision_conflict",
      message: "The pairing changed before this result was sent. Refresh the tournament.",
      currentRevision
    }, 409, { "Cache-Control": "no-store" });
  }
  if (!whiteKey || !blackKey || ARBITER_ADMIN_ENTRY_TYPES.has(arbiterText(board.entryType))) {
    throw new ApiError(409, "arbiter_administrative_pairing", "Administrative pairings cannot receive played results from Arbiter Access.");
  }
  const existing = await env.DB.prepare(`
    SELECT * FROM cloud_arbiter_results
    WHERE tournament_id = ? AND organizer_id = ? AND round_number = ? AND board_number = ? AND acknowledged_at IS NULL
    ORDER BY updated_at DESC
    LIMIT 1
  `).bind(row.id, session.organizer_id, round, boardNumber).first();
  const now = arbiterIsoNow();
  const currentBoardResult = arbiterText(board.result) || "-";
  const changed = currentBoardResult !== resultValue;
  let revision = currentRevision;
  let checksum = String(row.current_checksum || "");
  let canonicalSnapshot = cloudSyncCanonicalSnapshot(snapshot);
  let contentFingerprint = await cloudSyncSnapshotContentFingerprint(canonicalSnapshot);
  let objectKey = String(row.current_object_key || "");
  let submissionId = existing?.id || "";
  const resultStatements = [];
  if (existing) {
    resultStatements.push(env.DB.prepare(`
      UPDATE cloud_arbiter_results
      SET session_id = ?, result = ?, base_revision = ?, arbiter_name = ?, white_key = ?, black_key = ?, updated_at = ?
      WHERE id = ? AND acknowledged_at IS NULL AND EXISTS (
        SELECT 1 FROM cloud_tournaments
        WHERE id = ? AND organizer_id = ? AND current_revision = ?
      )
    `).bind(
      session.id,
      resultValue,
      changed ? currentRevision + 1 : currentRevision,
      session.name,
      whiteKey,
      blackKey,
      now,
      existing.id,
      row.id,
      session.organizer_id,
      currentRevision
    ));
  } else if (!existing) {
    submissionId = `arb-result:${crypto.randomUUID()}`;
    resultStatements.push(env.DB.prepare(`
      INSERT INTO cloud_arbiter_results (
        id, tournament_id, organizer_id, session_id, arbiter_name,
        round_number, board_number, white_key, black_key, result, base_revision,
        created_at, updated_at, acknowledged_at
      )
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL
      WHERE EXISTS (
        SELECT 1 FROM cloud_tournaments
        WHERE id = ? AND organizer_id = ? AND current_revision = ?
      )
    `).bind(
      submissionId,
      row.id,
      session.organizer_id,
      session.id,
      session.name,
      round,
      boardNumber,
      whiteKey,
      blackKey,
      resultValue,
      changed ? currentRevision + 1 : currentRevision,
      now,
      now,
      row.id,
      session.organizer_id,
      currentRevision
    ));
  }
  if (changed) {
    board.result = resultValue;
    canonicalSnapshot = cloudSyncCanonicalSnapshot(snapshot);
    const serialized = JSON.stringify(canonicalSnapshot);
    const bytes = encodeUtf8(serialized);
    if (!bytes.byteLength || bytes.byteLength > MAX_CLOUD_SNAPSHOT_BYTES) {
      throw new ApiError(413, "cloud_snapshot_too_large", "Cloud snapshot exceeds the 8 MiB beta limit.");
    }
    checksum = await sha256Hex2(bytes);
    contentFingerprint = await cloudSyncSnapshotContentFingerprint(canonicalSnapshot, true);
    revision = currentRevision + 1;
    objectKey = `private/organizers/${session.organizer_id}/tournaments/${row.id}/revisions/${String(revision).padStart(6, "0")}-${checksum.slice(0, 16)}.json`;
    const store = createSnapshotStorageForEnv(env);
    const writeResult = await store.writeExact({ key: objectKey, checksum, bytes });
    const statements = [
      env.DB.prepare(`
        INSERT INTO cloud_revisions (
          cloud_tournament_id, revision, object_key, checksum, size_bytes, created_at,
          client_version, device_id, device_label, reason, source_revision
        )
        SELECT ?, ?, ?, ?, ?, ?, 'web-arbiter', ?, ?, 'arbiter-result', ?
        WHERE EXISTS (
          SELECT 1 FROM cloud_tournaments
          WHERE id = ? AND organizer_id = ? AND current_revision = ?
        )
      `).bind(
        row.id,
        revision,
        objectKey,
        checksum,
        bytes.byteLength,
        now,
        arbiterText(session.device_id) || null,
        arbiterText(session.name) || null,
        currentRevision,
        row.id,
        session.organizer_id,
        currentRevision
      ),
      ...resultStatements,
      env.DB.prepare(`
        UPDATE cloud_tournaments
        SET current_revision = ?, current_checksum = ?, current_object_key = ?, updated_at = ?
        WHERE id = ? AND organizer_id = ? AND current_revision = ?
      `).bind(revision, checksum, objectKey, now, row.id, session.organizer_id, currentRevision),
      env.DB.prepare(`
        INSERT INTO cloud_tournament_fingerprints (cloud_tournament_id, revision, content_fingerprint, updated_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT (cloud_tournament_id) DO UPDATE SET
          revision = excluded.revision,
          content_fingerprint = excluded.content_fingerprint,
          updated_at = excluded.updated_at
      `).bind(row.id, revision, contentFingerprint, now),
      buildReplicaUpsertStatement(env.DB, {
        objectKey,
        tournamentId: row.id,
        revision,
        checksum,
        sizeBytes: bytes.byteLength,
        b2State: writeResult.b2State,
        r2State: writeResult.r2State,
        now
      }),
      ...buildRepairEnqueueStatements(env.DB, {
        objectKey,
        tournamentId: row.id,
        revision,
        checksum,
        pending: writeResult.pending,
        now
      }),
      env.DB.prepare(`
        UPDATE cloud_arbiter_sessions SET last_seen_at = ?, last_submit_at = ? WHERE id = ?
      `).bind(now, now, session.id)
    ];
    const dbResult = await env.DB.batch(statements);
    const updateIdx = 1 + resultStatements.length;
    if (Number(dbResult?.[0]?.meta?.changes || 0) !== 1 || Number(dbResult?.[updateIdx]?.meta?.changes || 0) !== 1) {
      throw new ApiError(409, "cloud_revision_conflict", "The tournament changed while this result was being stored. No current revision was overwritten.");
    }
  } else {
    await env.DB.batch([
      ...resultStatements,
      env.DB.prepare(`UPDATE cloud_arbiter_sessions SET last_seen_at = ?, last_submit_at = ? WHERE id = ?`).bind(now, now, session.id)
    ]);
  }
  const submission = submissionId ? await env.DB.prepare(`SELECT * FROM cloud_arbiter_results WHERE id = ?`).bind(submissionId).first() : existing;
  return json(request, {
    ok: true,
    unchanged: !changed,
    tournamentId: row.id,
    cloudTournamentId: row.id,
    internalId: String(row.local_key || ""),
    revision,
    previousRevision: changed ? currentRevision : null,
    checksum,
    contentFingerprint,
    snapshot: canonicalSnapshot,
    submission: submission ? arbiterSubmissionRecord(submission) : null
  }, 200, { "Cache-Control": "no-store" });
}
async function listOrganizerArbiterResults(request, env, tournamentId) {
  const organizer = await organizerFromBearer(request, env);
  await ensureArbiterAccessSchema(env);
  const row = await cloudTournamentForOrganizer(env, organizer.organizer_id, tournamentId, organizer.user_id);
  const result = await env.DB.prepare(`
    SELECT * FROM cloud_arbiter_results
    WHERE tournament_id = ? AND organizer_id = ? AND acknowledged_at IS NULL
    ORDER BY round_number ASC, board_number ASC, updated_at ASC
    LIMIT 1000
  `).bind(row.id, organizer.organizer_id).all();
  return json(request, { ok: true, results: (result?.results || []).map(arbiterSubmissionRecord) }, 200, { "Cache-Control": "no-store" });
}
async function acknowledgeOrganizerArbiterResults(request, env, tournamentId) {
  const organizer = await organizerFromBearer(request, env);
  await ensureArbiterAccessSchema(env);
  const row = await cloudTournamentForOrganizer(env, organizer.organizer_id, tournamentId, organizer.user_id);
  const body = await arbiterJsonBody(request);
  const guarded = Array.isArray(body.submissions) ? body.submissions.map((item) => ({ id: arbiterText(item?.id), updatedAt: arbiterText(item?.updatedAt) })).filter((item) => item.id && item.updatedAt).slice(0, 500) : [];
  const legacyIds = guarded.length ? [] : Array.isArray(body.submissionIds) ? [...new Set(body.submissionIds.map(arbiterText).filter(Boolean))].slice(0, 500) : [];
  if (!guarded.length && !legacyIds.length) {
    return json(request, { ok: true, acknowledged: 0, guarded: false }, 200, { "Cache-Control": "no-store" });
  }
  const now = arbiterIsoNow();
  const statements = guarded.length ? guarded.map((item) => env.DB.prepare(`
        UPDATE cloud_arbiter_results
        SET acknowledged_at = ?
        WHERE id = ? AND tournament_id = ? AND organizer_id = ?
          AND acknowledged_at IS NULL AND updated_at = ?
      `).bind(now, item.id, row.id, organizer.organizer_id, item.updatedAt)) : legacyIds.map((id) => env.DB.prepare(`
        UPDATE cloud_arbiter_results
        SET acknowledged_at = ?
        WHERE id = ? AND tournament_id = ? AND organizer_id = ? AND acknowledged_at IS NULL
      `).bind(now, id, row.id, organizer.organizer_id));
  const results = await env.DB.batch(statements);
  const acknowledged = results.reduce((sum, item) => sum + Number(item?.meta?.changes || 0), 0);
  return json(request, {
    ok: true,
    acknowledged,
    guarded: guarded.length > 0,
    requested: guarded.length || legacyIds.length
  }, 200, { "Cache-Control": "no-store" });
}
async function deleteCloudTournamentPermanently(request, env, tournamentId) {
  const organizer = await organizerFromBearer(request, env);
  await ensureCloudSchema(env);
  const row = await cloudTournamentForOrganizer(
    env,
    organizer.organizer_id,
    tournamentId,
    organizer.user_id
  );
  const rawExpected = request.headers.get("X-Expected-Revision");
  if (rawExpected === null || String(rawExpected).trim() === "") {
    throw new ApiError(
      428,
      "cloud_expected_revision_required",
      "X-Expected-Revision is required to permanently delete a Cloud tournament."
    );
  }
  const expectedRevision = integerInRange(rawExpected, 0, 2147483647, 0);
  const currentRevision = Math.max(0, Number(row.current_revision || 0));
  if (expectedRevision !== currentRevision) {
    return json(
      request,
      {
        ok: false,
        error: "cloud_revision_conflict",
        message: "Cloud tournament changed before it could be permanently deleted.",
        currentRevision
      },
      409,
      { "Cache-Control": "no-store" }
    );
  }
  if (!row.archived_at) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const lock = await env.DB.prepare(`
      UPDATE cloud_tournaments
      SET archived_at = ?, updated_at = ?
      WHERE
        id = ?
        AND organizer_id = ?
        AND current_revision = ?
        AND archived_at IS NULL
    `).bind(now, now, row.id, organizer.organizer_id, currentRevision).run();
    if (Number(lock?.meta?.changes || 0) !== 1) {
      const latest = await cloudTournamentForOrganizer(env, organizer.organizer_id, row.id);
      return json(
        request,
        {
          ok: false,
          error: "cloud_revision_conflict",
          message: "Cloud tournament changed before it could be permanently deleted.",
          currentRevision: Math.max(0, Number(latest.current_revision || 0))
        },
        409,
        { "Cache-Control": "no-store" }
      );
    }
  }
  const objectKeys = /* @__PURE__ */ new Set();
  if (row.current_object_key) objectKeys.add(String(row.current_object_key));
  const tableRows = await env.DB.prepare(`
    SELECT name
    FROM sqlite_master
    WHERE type = 'table' AND name LIKE 'cloud_%'
  `).all();
  const dependentDeletes = [];
  for (const tableRow of tableRows?.results || []) {
    const tableName = String(tableRow?.name || "");
    if (!/^cloud_[A-Za-z0-9_]+$/.test(tableName) || tableName === "cloud_tournaments" || tableName === "cloud_deleted_tournaments" || tableName === "cloud_replica_repair_queue") {
      continue;
    }
    const tableInfo = await env.DB.prepare(`PRAGMA table_info("${tableName}")`).all();
    const columns = (tableInfo?.results || []).map((column) => String(column?.name || ""));
    if (!columns.length) continue;
    let referenceColumn = "";
    try {
      const foreignKeys = await env.DB.prepare(`PRAGMA foreign_key_list("${tableName}")`).all();
      const relation = (foreignKeys?.results || []).find(
        (entry) => String(entry?.table || "") === "cloud_tournaments" && String(entry?.to || "") === "id"
      );
      referenceColumn = String(relation?.from || "");
    } catch {
    }
    if (!referenceColumn) {
      referenceColumn = columns.find((name) => name === "tournament_id" || name === "cloud_tournament_id") || "";
    }
    if (!referenceColumn || !columns.includes(referenceColumn)) continue;
    const objectColumns = columns.filter((name) => /object_key$/i.test(name));
    if (objectColumns.length) {
      const projection = objectColumns.map((name) => `"${name}"`).join(", ");
      const rows = await env.DB.prepare(
        `SELECT ${projection} FROM "${tableName}" WHERE "${referenceColumn}" = ?`
      ).bind(row.id).all();
      for (const item of rows?.results || []) {
        for (const name of objectColumns) {
          const value = item?.[name];
          if (value) objectKeys.add(String(value));
        }
      }
    }
    dependentDeletes.push(
      env.DB.prepare(`DELETE FROM "${tableName}" WHERE "${referenceColumn}" = ?`).bind(row.id)
    );
  }
  const deleteNow = (/* @__PURE__ */ new Date()).toISOString();
  const storageConfig = resolveStorageConfig(env);
  const statements = [
    ...dependentDeletes,
    env.DB.prepare(`
      DELETE FROM cloud_tournaments
      WHERE id = ? AND organizer_id = ? AND current_revision = ?
    `).bind(row.id, organizer.organizer_id, currentRevision),
    ...buildDeleteTombstoneStatements(env.DB, {
      tournamentId: row.id,
      organizerId: organizer.organizer_id,
      objectKeys: [...objectKeys],
      now: deleteNow,
      hasR2: storageConfig.hasR2
    })
  ];
  const results = await env.DB.batch(statements);
  const parentResult = results[dependentDeletes.length];
  if (Number(parentResult?.meta?.changes || 0) !== 1) {
    throw new ApiError(
      409,
      "cloud_revision_conflict",
      "Cloud tournament changed before permanent deletion completed. Refresh the tournament list and try again."
    );
  }
  let deletedObjectCount = 0;
  let objectCleanupWarnings = 0;
  const store = createSnapshotStorageForEnv(env, { useCache: false });
  for (const key of objectKeys) {
    const outcomes = await store.deleteExactEverywhere(key);
    const cleanedBackends = Object.entries(outcomes).filter(([, v]) => v === "deleted").map(([k]) => k);
    for (const backend of cleanedBackends) {
      try {
        await env.DB.prepare(`
          UPDATE cloud_replica_repair_queue
          SET status = 'completed', updated_at = ?
          WHERE object_key = ? AND target_backend = ? AND action = 'delete'
        `).bind(deleteNow, key, backend).run();
      } catch {
      }
    }
    if (cleanedBackends.length > 0) deletedObjectCount += 1;
    else objectCleanupWarnings += 1;
  }
  return json(
    request,
    {
      ok: true,
      private: true,
      deleted: true,
      permanent: true,
      tournamentId: row.id,
      deletedRevision: currentRevision,
      deletedObjectCount,
      objectCleanupWarnings
    },
    200,
    { "Cache-Control": "no-store" }
  );
}
async function restoreArchivedCloudTournament(request, env, tournamentId) {
  const organizer = await organizerFromBearer(request, env);
  const row = await cloudTournamentForOrganizer(
    env,
    organizer.organizer_id,
    tournamentId,
    organizer.user_id
  );
  if (!row.archived_at) {
    return json(
      request,
      { ok: true, private: true, restored: true, unchanged: true, tournament: cloudTournamentRecord(row) },
      200,
      { "Cache-Control": "no-store" }
    );
  }
  const now = (/* @__PURE__ */ new Date()).toISOString();
  await env.DB.prepare(`
    UPDATE cloud_tournaments
    SET archived_at = NULL, updated_at = ?
    WHERE id = ? AND organizer_id = ?
  `).bind(now, row.id, organizer.organizer_id).run();
  const restored = await cloudTournamentForOrganizer(env, organizer.organizer_id, row.id);
  return json(
    request,
    { ok: true, private: true, restored: true, unchanged: false, tournament: cloudTournamentRecord(restored) },
    200,
    { "Cache-Control": "no-store" }
  );
}
async function createCloudTournament(request, env) {
  const organizer = await organizerFromBearer(request, env);
  await ensureCloudSchema(env);
  const body = await readJson(
    request,
    MAX_CREATE_BYTES
  );
  const localKey = requiredText(
    body.localKey,
    "localKey",
    180
  );
  const name = requiredText(
    body.name,
    "name",
    240
  );
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const existing = await env.DB.prepare(`
    SELECT
      id,
      organizer_id,
      local_key,
      name,
      current_revision,
      current_checksum,
      current_object_key,
      created_at,
      updated_at,
      archived_at
    FROM cloud_tournaments
    WHERE
      organizer_id = ?
      AND local_key = ?
    LIMIT 1
  `).bind(
    organizer.organizer_id,
    localKey
  ).first();
  if (existing) {
    if (String(existing.name || "") !== name) {
      await env.DB.prepare(`
        UPDATE cloud_tournaments
        SET
          name = ?,
          updated_at = ?
        WHERE
          id = ?
          AND organizer_id = ?
      `).bind(
        name,
        now,
        existing.id,
        organizer.organizer_id
      ).run();
      existing.name = name;
      existing.updated_at = now;
    }
    await touchCloudDevice(
      env,
      organizer,
      body,
      request
    );
    return json(
      request,
      {
        ok: true,
        created: false,
        private: true,
        tournament: cloudTournamentRecord(existing)
      },
      200,
      { "Cache-Control": "no-store" }
    );
  }
  const id = `cloud_${crypto.randomUUID().replace(/-/g, "")}`;
  await env.DB.prepare(`
    INSERT INTO cloud_tournaments (
      id,
      organizer_id,
      user_id,
      local_key,
      name,
      current_revision,
      current_checksum,
      current_object_key,
      created_at,
      updated_at,
      archived_at
    )
    VALUES (
      ?, ?, ?, ?, ?, 0,
      NULL, NULL, ?, ?, NULL
    )
  `).bind(
    id,
    organizer.organizer_id,
    organizer.user_id || null,
    localKey,
    name,
    now,
    now
  ).run();
  await touchCloudDevice(
    env,
    organizer,
    body,
    request
  );
  return json(
    request,
    {
      ok: true,
      created: true,
      private: true,
      tournament: {
        id,
        localKey,
        name,
        revision: 0,
        checksum: null,
        createdAt: now,
        updatedAt: now,
        archived: false,
        archivedAt: null
      }
    },
    201,
    { "Cache-Control": "no-store" }
  );
}
async function getCloudTournament(request, env, tournamentId) {
  const organizer = await organizerFromBearer(request, env);
  const row = await cloudTournamentForOrganizer(
    env,
    organizer.organizer_id,
    tournamentId,
    organizer.user_id
  );
  return json(
    request,
    {
      ok: true,
      private: true,
      tournament: cloudTournamentRecord(row)
    },
    200,
    { "Cache-Control": "no-store" }
  );
}
function validateCloudSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    throw new ApiError(
      400,
      "invalid_cloud_snapshot",
      "Cloud snapshot must be a JSON object."
    );
  }
  const candidate = snapshot.data;
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
    throw new ApiError(
      400,
      "invalid_cloud_snapshot",
      "Cloud snapshot data is missing."
    );
  }
  const tournaments = candidate.tournaments;
  if (!tournaments || typeof tournaments !== "object" || Array.isArray(tournaments)) {
    throw new ApiError(
      400,
      "invalid_cloud_snapshot",
      "Cloud snapshot tournament data is missing."
    );
  }
  const names = Object.keys(tournaments);
  if (names.length !== 1) {
    throw new ApiError(
      400,
      "cloud_snapshot_scope",
      "A Cloud Workspace snapshot must contain exactly one tournament."
    );
  }
  const current = String(
    candidate.currentTournament || snapshot.currentTournament || ""
  ).trim();
  if (!current || current !== names[0]) {
    throw new ApiError(
      400,
      "cloud_snapshot_scope",
      "Cloud snapshot current tournament does not match its single-tournament scope."
    );
  }
  if (snapshot?.telegramGlobal?.token || snapshot?.telegram?.token) {
    throw new ApiError(
      400,
      "cloud_snapshot_contains_secret",
      "Cloud snapshot contains a local Telegram credential and was rejected."
    );
  }
  return {
    name: current
  };
}
var CLOUD_SYNC_VOLATILE_KEYS = /* @__PURE__ */ new Set([
  "updatedat",
  "lastviewedat",
  "lastaccess",
  "requesttimestamp",
  "requesttimestamps",
  "cachetimestamp",
  "cachetimestamps",
  "generatedat",
  "serverprocessingmetadata",
  "processingmetadata",
  "browserstate",
  "browserdata",
  "sessionstate",
  "sessiondata"
]);
var CLOUD_SYNC_LOCAL_KEYS = /* @__PURE__ */ new Set([
  "organizertoken",
  "managetoken",
  "managekey",
  "admintoken",
  "authtoken",
  "accesstoken",
  "refreshtoken",
  "devicetoken",
  "password",
  "secret",
  "devicesecret",
  "aeskey",
  "aes",
  "iv",
  "filepath",
  "folderpath",
  "installationpath",
  "windowspath",
  "linuxpath",
  "executablepath",
  "workingdirectory",
  "serialport",
  "usbpath",
  "dgtport",
  // private_cloud_sync_checker_provenance_v1
  "lastcheckeruisource",
  "lastcheckeruibuildversion",
  "lastcheckeruicheckedat",
  "connectedorganizer",
  "organizeraccount",
  "organizersession",
  "accountsession",
  "authsession",
  "cloudworkspaceaccount",
  "currentaccount",
  "currentorganizeraccount"
]);
function cloudSyncStripTransportVolatile(value) {
  if (Array.isArray(value)) return value.map(cloudSyncStripTransportVolatile);
  if (!value || typeof value !== "object") return value;
  const out = {};
  for (const [key, item] of Object.entries(value)) {
    if (CLOUD_SYNC_VOLATILE_KEYS.has(String(key).toLowerCase())) continue;
    out[key] = cloudSyncStripTransportVolatile(item);
  }
  return out;
}
function cloudSyncStripLocal(value) {
  if (Array.isArray(value)) return value.map(cloudSyncStripLocal);
  if (!value || typeof value !== "object") return value;
  const out = {};
  for (const [key, item] of Object.entries(value)) {
    if (CLOUD_SYNC_LOCAL_KEYS.has(String(key).toLowerCase())) continue;
    out[key] = cloudSyncStripLocal(item);
  }
  return out;
}
function cloudSyncCanonicalValue(value) {
  if (Array.isArray(value)) return value.map(cloudSyncCanonicalValue);
  if (!value || typeof value !== "object") return value;
  const out = {};
  for (const key of Object.keys(value).sort()) {
    if (value[key] !== void 0) out[key] = cloudSyncCanonicalValue(value[key]);
  }
  return out;
}
function cloudSyncTournamentFromSnapshot(snapshot) {
  const tournaments = snapshot?.data?.tournaments;
  if (!tournaments || typeof tournaments !== "object") {
    throw new ApiError(400, "cloud_snapshot_invalid", "Cloud snapshot does not contain a tournament object.");
  }
  const keys = Object.keys(tournaments);
  const requested = String(snapshot?.data?.currentTournament || snapshot?.currentTournament || "").trim();
  const key = requested && tournaments[requested] ? requested : keys[0];
  const tournament = key ? tournaments[key] : null;
  if (!tournament || typeof tournament !== "object") {
    throw new ApiError(400, "cloud_snapshot_invalid", "Cloud snapshot does not contain a tournament object.");
  }
  return tournament;
}
function cloudSyncTournamentContent(snapshot, alreadyCloned = false) {
  const sourceTournament = cloudSyncTournamentFromSnapshot(snapshot);
  const base = alreadyCloned ? sourceTournament : JSON.parse(JSON.stringify(sourceTournament));
  const tournament = cloudSyncStripLocal(cloudSyncStripTransportVolatile(base));
  delete tournament.cloud;
  delete tournament.online;
  delete tournament.hub;
  delete tournament.publication;
  delete tournament.savedAt;
  delete tournament.dgt;
  delete tournament.uiState;
  delete tournament.runtimeState;
  if (tournament.telegram && typeof tournament.telegram === "object") {
    delete tournament.telegram.token;
    delete tournament.telegram.botToken;
  }
  return cloudSyncCanonicalValue(tournament);
}
async function cloudSyncSnapshotContentFingerprint(snapshot, alreadyCanonical = false) {
  const bytes = encodeUtf8(JSON.stringify(cloudSyncTournamentContent(snapshot, alreadyCanonical)));
  return sha256Hex2(bytes);
}
function cloudSyncCanonicalSnapshot(snapshot) {
  return cloudSyncCanonicalValue(cloudSyncStripTransportVolatile(snapshot));
}
async function putCloudSnapshot(request, env, tournamentId) {
  const reqStart = Date.now();
  const organizer = await organizerFromBearer(request, env);
  const row = await cloudTournamentForOrganizer(env, organizer.organizer_id, tournamentId, organizer.user_id);
  const body = await readJson(request, MAX_CLOUD_SNAPSHOT_BYTES + 64 * 1024);
  const snapshot = body?.snapshot;
  const validated = validateCloudSnapshot(snapshot);
  const serStart = Date.now();
  const canonicalSnapshot = cloudSyncCanonicalSnapshot(snapshot);
  const serialized = JSON.stringify(canonicalSnapshot);
  const bytes = encodeUtf8(serialized);
  if (!bytes.byteLength || bytes.byteLength > MAX_CLOUD_SNAPSHOT_BYTES) {
    throw new ApiError(413, "cloud_snapshot_too_large", "Cloud snapshot exceeds the 8 MiB beta limit.");
  }
  const checksum = await sha256Hex2(bytes);
  const contentFingerprint = await cloudSyncSnapshotContentFingerprint(canonicalSnapshot);
  const serializeMs = Date.now() - serStart;
  const expectedRevision = integerInRange(
    body?.baseRevision ?? request.headers.get("X-Expected-Revision") ?? 0,
    0,
    2147483647,
    0
  );
  const currentRevision = Math.max(0, Number(row.current_revision || 0));
  if (row.current_checksum && timingSafeEqual(String(row.current_checksum), checksum)) {
    await touchCloudDevice(env, organizer, body, request);
    return json(request, {
      ok: true,
      private: true,
      unchanged: true,
      tournamentId: row.id,
      cloudTournamentId: row.id,
      internalId: String(row.local_key || ""),
      revision: currentRevision,
      checksum,
      contentFingerprint,
      snapshot: canonicalSnapshot,
      updatedAt: String(row.updated_at || "")
    }, 200, {
      "Cache-Control": "no-store",
      "Server-Timing": `serialize;dur=${serializeMs}, total;dur=${Date.now() - reqStart}`
    });
  }
  let fpRow = null;
  if (currentRevision > 0) {
    try {
      fpRow = await env.DB.prepare(`
        SELECT revision, content_fingerprint
        FROM cloud_tournament_fingerprints
        WHERE cloud_tournament_id = ?
        LIMIT 1
      `).bind(row.id).first();
    } catch {
      fpRow = null;
    }
    if (fpRow && Number(fpRow.revision) === currentRevision && timingSafeEqual(String(fpRow.content_fingerprint || ""), String(contentFingerprint))) {
      await touchCloudDevice(env, organizer, body, request);
      return json(request, {
        ok: true,
        private: true,
        unchanged: true,
        tournamentId: row.id,
        cloudTournamentId: row.id,
        internalId: String(row.local_key || ""),
        revision: currentRevision,
        checksum: String(row.current_checksum || checksum),
        contentFingerprint,
        snapshot: canonicalSnapshot,
        updatedAt: String(row.updated_at || "")
      }, 200, {
        "Cache-Control": "no-store",
        "Server-Timing": `serialize;dur=${serializeMs}, total;dur=${Date.now() - reqStart}`
      });
    }
  }
  const store = createSnapshotStorageForEnv(env);
  if (currentRevision > 0 && row.current_object_key && (!fpRow || Number(fpRow.revision) !== currentRevision)) {
    try {
      let currentSnapshot = null;
      if (row.current_checksum && /^[a-f0-9]{64}$/.test(String(row.current_checksum))) {
        const loaded = await store.readJsonExact({
          key: row.current_object_key,
          checksum: String(row.current_checksum)
        });
        currentSnapshot = loaded?.snapshot || null;
      } else {
        currentSnapshot = await b2DownloadJson(env, row.current_object_key);
      }
      if (currentSnapshot) {
        validateCloudSnapshot(currentSnapshot);
        const currentContentFingerprint = await cloudSyncSnapshotContentFingerprint(currentSnapshot);
        if (timingSafeEqual(String(currentContentFingerprint), String(contentFingerprint))) {
          try {
            await env.DB.prepare(`
              INSERT INTO cloud_tournament_fingerprints (cloud_tournament_id, revision, content_fingerprint, updated_at)
              VALUES (?, ?, ?, ?)
              ON CONFLICT (cloud_tournament_id) DO UPDATE SET
                revision = excluded.revision,
                content_fingerprint = excluded.content_fingerprint,
                updated_at = excluded.updated_at
            `).bind(row.id, currentRevision, currentContentFingerprint, (/* @__PURE__ */ new Date()).toISOString()).run();
          } catch {
          }
          await touchCloudDevice(env, organizer, body, request);
          return json(request, {
            ok: true,
            private: true,
            unchanged: true,
            tournamentId: row.id,
            cloudTournamentId: row.id,
            internalId: String(row.local_key || ""),
            revision: currentRevision,
            checksum: String(row.current_checksum || checksum),
            contentFingerprint,
            snapshot: cloudSyncCanonicalSnapshot(currentSnapshot),
            updatedAt: String(row.updated_at || "")
          }, 200, {
            "Cache-Control": "no-store",
            "Server-Timing": `serialize;dur=${serializeMs}, total;dur=${Date.now() - reqStart}`
          });
        }
      }
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (error instanceof StorageError && error.classification === "object_corrupted") throw error;
    }
  }
  if (expectedRevision !== currentRevision) {
    return json(request, {
      ok: false,
      error: "cloud_revision_conflict",
      message: "The cloud copy changed on another device. No data was overwritten.",
      currentRevision,
      expectedRevision
    }, 409, { "Cache-Control": "no-store" });
  }
  const revision = currentRevision + 1;
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const objectKey = `private/organizers/${organizer.organizer_id}/tournaments/${row.id}/revisions/${String(revision).padStart(6, "0")}-${checksum.slice(0, 16)}.json`;
  const storageStart = Date.now();
  const writeResult = await store.writeExact({ key: objectKey, checksum, bytes });
  const storageMs = Date.now() - storageStart;
  const d1Start = Date.now();
  const result = await env.DB.batch([
    env.DB.prepare(`
      INSERT INTO cloud_revisions (
        cloud_tournament_id, revision, object_key, checksum, size_bytes, created_at,
        client_version, device_id, device_label, reason, source_revision
      )
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, 'sync', NULL
      WHERE EXISTS (
        SELECT 1 FROM cloud_tournaments
        WHERE id = ? AND organizer_id = ? AND current_revision = ?
      )
    `).bind(
      row.id,
      revision,
      objectKey,
      checksum,
      bytes.byteLength,
      now,
      clientVersionFromRequest(request),
      cloudDeviceId(body?.deviceId) || null,
      optionalText(body?.deviceLabel, 160),
      row.id,
      organizer.organizer_id,
      currentRevision
    ),
    env.DB.prepare(`
      UPDATE cloud_tournaments
      SET name = ?, current_revision = ?, current_checksum = ?, current_object_key = ?, updated_at = ?
      WHERE id = ? AND organizer_id = ? AND current_revision = ?
    `).bind(
      validated.name,
      revision,
      checksum,
      objectKey,
      now,
      row.id,
      organizer.organizer_id,
      currentRevision
    ),
    env.DB.prepare(`
      INSERT INTO cloud_tournament_fingerprints (cloud_tournament_id, revision, content_fingerprint, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT (cloud_tournament_id) DO UPDATE SET
        revision = excluded.revision,
        content_fingerprint = excluded.content_fingerprint,
        updated_at = excluded.updated_at
    `).bind(row.id, revision, contentFingerprint, now),
    buildReplicaUpsertStatement(env.DB, {
      objectKey,
      tournamentId: row.id,
      revision,
      checksum,
      sizeBytes: bytes.byteLength,
      b2State: writeResult.b2State,
      r2State: writeResult.r2State,
      now
    }),
    ...buildRepairEnqueueStatements(env.DB, {
      objectKey,
      tournamentId: row.id,
      revision,
      checksum,
      pending: writeResult.pending,
      now
    })
  ]);
  const d1Ms = Date.now() - d1Start;
  if (Number(result?.[0]?.meta?.changes || 0) !== 1 || Number(result?.[1]?.meta?.changes || 0) !== 1) {
    throw new ApiError(
      409,
      "cloud_revision_conflict",
      "The cloud copy changed while this revision was being stored. No current revision was overwritten."
    );
  }
  await touchCloudDevice(env, organizer, body, request);
  return json(request, {
    ok: true,
    private: true,
    unchanged: false,
    tournamentId: row.id,
    cloudTournamentId: row.id,
    internalId: String(row.local_key || ""),
    revision,
    previousRevision: currentRevision || null,
    checksum,
    contentFingerprint,
    snapshot: canonicalSnapshot,
    size: bytes.byteLength,
    updatedAt: now
  }, 201, {
    "Cache-Control": "no-store",
    "Server-Timing": `serialize;dur=${serializeMs}, storage;dur=${storageMs}, d1;dur=${d1Ms}, total;dur=${Date.now() - reqStart}`
  });
}
async function cloudRevisionRow(env, tournamentId, revision) {
  const rev = Number(revision);
  if (!Number.isInteger(rev) || rev < 1) {
    throw new ApiError(
      400,
      "invalid_cloud_revision",
      "Cloud revision must be a positive integer."
    );
  }
  const row = await env.DB.prepare(`
      SELECT
        cloud_tournament_id,
        revision,
        object_key,
        checksum,
        size_bytes,
        created_at,
        client_version,
        device_id,
        device_label,
        reason,
        source_revision
      FROM cloud_revisions
      WHERE
        cloud_tournament_id = ?
        AND revision = ?
      LIMIT 1
    `).bind(
    tournamentId,
    rev
  ).first();
  if (!row) {
    throw new ApiError(
      404,
      "cloud_revision_not_found",
      "Cloud revision was not found."
    );
  }
  return row;
}
function cloudRevisionRecord(row) {
  return {
    revision: Number(row.revision || 0),
    checksum: row.checksum,
    size: Number(row.size_bytes || 0),
    createdAt: row.created_at,
    clientVersion: row.client_version || "",
    deviceId: row.device_id || "",
    deviceLabel: row.device_label || "",
    reason: row.reason || "sync",
    sourceRevision: row.source_revision == null ? null : Number(row.source_revision)
  };
}
async function getCloudCurrentSnapshot(request, env, tournamentId) {
  const organizer = await organizerFromBearer(request, env);
  const tournament = await cloudTournamentForOrganizer(
    env,
    organizer.organizer_id,
    tournamentId,
    organizer.user_id
  );
  const revision = Math.max(
    0,
    Number(
      tournament.current_revision || 0
    )
  );
  if (!revision || !tournament.current_object_key) {
    throw new ApiError(
      404,
      "cloud_snapshot_not_found",
      "This cloud tournament does not have a stored snapshot yet."
    );
  }
  let snapshot = null;
  const storageStart = Date.now();
  if (tournament.current_checksum && /^[a-f0-9]{64}$/.test(String(tournament.current_checksum))) {
    const store = createSnapshotStorageForEnv(env);
    const loaded = await store.readJsonExact({
      key: tournament.current_object_key,
      checksum: String(tournament.current_checksum)
    });
    snapshot = loaded?.snapshot || null;
  } else {
    snapshot = await b2DownloadJson(
      env,
      tournament.current_object_key
    );
  }
  const storageMs = Date.now() - storageStart;
  if (!snapshot) {
    throw new ApiError(
      502,
      "cloud_snapshot_missing",
      "Cloud snapshot metadata exists but the stored object is missing."
    );
  }
  validateCloudSnapshot(snapshot);
  return json(
    request,
    {
      ok: true,
      private: true,
      tournament: cloudTournamentRecord(tournament),
      snapshot
    },
    200,
    {
      "Cache-Control": "no-store",
      "Server-Timing": `storage;dur=${storageMs}`
    }
  );
}
async function listCloudRevisions(request, env, tournamentId) {
  const organizer = await organizerFromBearer(request, env);
  const tournament = await cloudTournamentForOrganizer(
    env,
    organizer.organizer_id,
    tournamentId,
    organizer.user_id
  );
  const result = await env.DB.prepare(`
      SELECT
        cloud_tournament_id,
        revision,
        object_key,
        checksum,
        size_bytes,
        created_at,
        client_version,
        device_id,
        device_label,
        reason,
        source_revision
      FROM cloud_revisions
      WHERE cloud_tournament_id = ?
      ORDER BY revision DESC
      LIMIT ?
    `).bind(
    tournament.id,
    MAX_CLOUD_REVISIONS
  ).all();
  return json(
    request,
    {
      ok: true,
      private: true,
      tournament: cloudTournamentRecord(tournament),
      revisions: (result?.results || []).map(cloudRevisionRecord)
    },
    200,
    { "Cache-Control": "no-store" }
  );
}
async function getCloudRevisionSnapshot(request, env, tournamentId, revision) {
  const organizer = await organizerFromBearer(request, env);
  const tournament = await cloudTournamentForOrganizer(
    env,
    organizer.organizer_id,
    tournamentId,
    organizer.user_id
  );
  const rev = await cloudRevisionRow(
    env,
    tournament.id,
    revision
  );
  let snapshot = null;
  if (rev.checksum && /^[a-f0-9]{64}$/.test(String(rev.checksum))) {
    const store = createSnapshotStorageForEnv(env);
    const loaded = await store.readJsonExact({
      key: rev.object_key,
      checksum: String(rev.checksum)
    });
    snapshot = loaded?.snapshot || null;
  } else {
    snapshot = await b2DownloadJson(
      env,
      rev.object_key
    );
  }
  if (!snapshot) {
    throw new ApiError(
      502,
      "cloud_snapshot_missing",
      "Stored cloud revision object is missing."
    );
  }
  validateCloudSnapshot(snapshot);
  return json(
    request,
    {
      ok: true,
      private: true,
      tournament: cloudTournamentRecord(tournament),
      revision: cloudRevisionRecord(rev),
      snapshot
    },
    200,
    { "Cache-Control": "no-store" }
  );
}
async function restoreCloudRevision(request, env, tournamentId, revision) {
  const organizer = await organizerFromBearer(request, env);
  const tournament = await cloudTournamentForOrganizer(
    env,
    organizer.organizer_id,
    tournamentId,
    organizer.user_id
  );
  const source = await cloudRevisionRow(
    env,
    tournament.id,
    revision
  );
  const store = createSnapshotStorageForEnv(env);
  let bytes = null;
  if (source.checksum && /^[a-f0-9]{64}$/.test(String(source.checksum))) {
    const loaded = await store.readExact({
      key: source.object_key,
      checksum: String(source.checksum)
    });
    bytes = loaded?.bytes || null;
  } else {
    const response = await b2DownloadRaw(env, source.object_key);
    if (response) {
      bytes = new Uint8Array(await response.arrayBuffer());
    }
  }
  if (!bytes) {
    throw new ApiError(
      502,
      "cloud_snapshot_missing",
      "Stored cloud revision object is missing."
    );
  }
  if (!bytes.byteLength || bytes.byteLength > MAX_CLOUD_SNAPSHOT_BYTES) {
    throw new ApiError(
      502,
      "invalid_stored_snapshot",
      "Stored cloud revision has an invalid size."
    );
  }
  let parsed;
  try {
    parsed = JSON.parse(
      new TextDecoder().decode(bytes)
    );
  } catch {
    throw new ApiError(
      502,
      "invalid_stored_snapshot",
      "Stored cloud revision is not valid JSON."
    );
  }
  validateCloudSnapshot(parsed);
  const contentFingerprint = await cloudSyncSnapshotContentFingerprint(parsed);
  const currentRevision = Math.max(
    0,
    Number(
      tournament.current_revision || 0
    )
  );
  const newRevision = currentRevision + 1;
  const checksum = await sha256Hex2(bytes);
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const objectKey = `private/organizers/${organizer.organizer_id}/tournaments/${tournament.id}/revisions/${String(newRevision).padStart(6, "0")}-${checksum.slice(0, 16)}-restore.json`;
  const writeResult = await store.writeExact({ key: objectKey, checksum, bytes });
  const result = await env.DB.batch([
    env.DB.prepare(`
        INSERT INTO cloud_revisions (
          cloud_tournament_id,
          revision,
          object_key,
          checksum,
          size_bytes,
          created_at,
          client_version,
          device_id,
          device_label,
          reason,
          source_revision
        )
        SELECT
          ?, ?, ?, ?, ?, ?, ?,
          NULL,
          NULL,
          'restore',
          ?
        WHERE EXISTS (
          SELECT 1
          FROM cloud_tournaments
          WHERE
            id = ?
            AND organizer_id = ?
            AND current_revision = ?
        )
      `).bind(
      tournament.id,
      newRevision,
      objectKey,
      checksum,
      bytes.byteLength,
      now,
      clientVersionFromRequest(request),
      Number(source.revision),
      tournament.id,
      organizer.organizer_id,
      currentRevision
    ),
    env.DB.prepare(`
        UPDATE cloud_tournaments
        SET
          current_revision = ?,
          current_checksum = ?,
          current_object_key = ?,
          updated_at = ?
        WHERE
          id = ?
          AND organizer_id = ?
          AND current_revision = ?
      `).bind(
      newRevision,
      checksum,
      objectKey,
      now,
      tournament.id,
      organizer.organizer_id,
      currentRevision
    ),
    env.DB.prepare(`
        INSERT INTO cloud_tournament_fingerprints (cloud_tournament_id, revision, content_fingerprint, updated_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT (cloud_tournament_id) DO UPDATE SET
          revision = excluded.revision,
          content_fingerprint = excluded.content_fingerprint,
          updated_at = excluded.updated_at
      `).bind(tournament.id, newRevision, contentFingerprint, now),
    buildReplicaUpsertStatement(env.DB, {
      objectKey,
      tournamentId: tournament.id,
      revision: newRevision,
      checksum,
      sizeBytes: bytes.byteLength,
      b2State: writeResult.b2State,
      r2State: writeResult.r2State,
      now
    }),
    ...buildRepairEnqueueStatements(env.DB, {
      objectKey,
      tournamentId: tournament.id,
      revision: newRevision,
      checksum,
      pending: writeResult.pending,
      now
    })
  ]);
  if (Number(
    result?.[0]?.meta?.changes || 0
  ) !== 1 || Number(
    result?.[1]?.meta?.changes || 0
  ) !== 1) {
    throw new ApiError(
      409,
      "cloud_revision_conflict",
      "The cloud copy changed while restore was being committed. No current revision was overwritten."
    );
  }
  return json(
    request,
    {
      ok: true,
      private: true,
      restoredFromRevision: Number(source.revision),
      revision: newRevision,
      checksum,
      updatedAt: now
    },
    201,
    { "Cache-Control": "no-store" }
  );
}
async function health(request, env) {
  const url = new URL(request.url);
  const deep = url.searchParams.get("deep") === "1";
  const storageConfig = resolveStorageConfig(env);
  let d1 = false;
  let b2 = false;
  let participantAccessTokens = false;
  try {
    const row = await env.DB.prepare("SELECT 1 AS ok").first();
    d1 = Number(row?.ok) === 1;
  } catch (error) {
    console.error("D1 health failed", error?.code || "db_error");
  }
  try {
    const bucket = await b2VerifyBucket(env, { fresh: deep });
    b2 = bucket?.bucketId === String(env.B2_BUCKET_ID || "").trim();
  } catch (error) {
    console.error("B2 health failed", error?.code || "b2_error");
  }
  try {
    const participantRow = await env.DB.prepare("SELECT COUNT(*) AS count FROM participant_access_tokens").first();
    participantAccessTokens = Number.isFinite(Number(participantRow?.count));
  } catch (error) {
    console.error("Participant access-token health failed", error?.code || "db_error");
  }
  const storageOk = storageConfig.mode === "dual_active" ? b2 || storageConfig.hasR2 : b2;
  const healthy = d1 && storageOk && participantAccessTokens;
  const b2Diag = defaultB2Client.getDiagnostics();
  return json(
    request,
    {
      ok: healthy,
      service: "Chess-Publisher Hub API",
      apiVersion: API_VERSION,
      d1,
      b2,
      storageMode: storageConfig.mode,
      r2Bound: storageConfig.hasR2,
      b2Circuit: b2Diag.circuit.state,
      softDelete: true,
      recoveryDays: RECOVERY_DAYS,
      organizerAuth: true,
      desktopCors: true,
      regulationsFiles: true,
      unicodeContent: true,
      allTieBreaks: true,
      participantAccessTokens,
      tokenRegistry: true,
      organizerCredentialRevoke: true
    },
    healthy ? 200 : 503,
    { "Cache-Control": "no-store" }
  );
}
async function getAdminStorageStatus(request, env) {
  await requireBetaCreateKey(request, env);
  await ensureCloudSchema(env);
  const summary = await getStorageMonitoringSummary(env);
  return json(request, summary, 200, { "Cache-Control": "no-store" });
}
async function runAdminStorageProbe(request, env) {
  await requireBetaCreateKey(request, env);
  const report = await runSyntheticStorageProbe(env);
  return json(request, report, report.ok ? 200 : 503, { "Cache-Control": "no-store" });
}
async function runAdminStorageRepair(request, env) {
  await requireBetaCreateKey(request, env);
  await ensureCloudSchema(env);
  const url = new URL(request.url);
  const limit = integerInRange(url.searchParams.get("limit") || 15, 1, 50, 15);
  const summary = await processReplicaRepairBatch(env, { limit });
  return json(request, { ok: true, ...summary }, 200, { "Cache-Control": "no-store" });
}
async function runAdminStorageBackfill(request, env) {
  await requireBetaCreateKey(request, env);
  await ensureCloudSchema(env);
  let body = {};
  try {
    body = await readJson(request, 8192);
  } catch {
    body = {};
  }
  const afterTournamentId = optionalText(body?.afterTournamentId, 128);
  const afterRevision = integerInRange(body?.afterRevision ?? 0, 0, 2147483647, 0);
  const limit = integerInRange(body?.limit ?? 20, 1, 50, 20);
  const summary = await backfillReplicasBatch(env, {
    afterTournamentId,
    afterRevision,
    limit
  });
  return json(request, { ok: true, ...summary }, 200, { "Cache-Control": "no-store" });
}
async function proxyOfficialFideArchive(request, env, fileName) {
  const origin = request.headers.get("Origin");
  if (origin !== null && origin !== "" && !isAllowedCorsOrigin(origin, env)) {
    throw new ApiError(403, "origin_not_allowed", "Request origin is not allowed.");
  }
  const upstreamUrl = `https://ratings.fide.com/download/${fileName}`;
  let upstream;
  try {
    upstream = await fetch(upstreamUrl, {
      method: request.method,
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) ChessPublisher-FIDE-Relay/1.0",
        Accept: "application/zip,application/octet-stream,*/*"
      },
      cf: { cacheEverything: true, cacheTtl: 3600 }
    });
  } catch {
    return json(
      request,
      { ok: false, error: "fide_upstream_failed" },
      502,
      { "Cache-Control": PRIVATE_NO_STORE },
      env
    );
  }
  if (!upstream.ok) {
    return json(
      request,
      { ok: false, error: "fide_upstream_failed", upstreamStatus: upstream.status },
      502,
      { "Cache-Control": PRIVATE_NO_STORE },
      env
    );
  }
  const headers = buildCorsHeaders(request, env, {
    publicCacheable: false,
    extra: {
      "Content-Type": upstream.headers.get("Content-Type") || "application/zip",
      "Cache-Control": "public, max-age=3600",
      "X-Fide-Source": upstreamUrl
    }
  });
  for (const name of ["Content-Length", "ETag", "Last-Modified"]) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Response(request.method === "HEAD" ? null : upstream.body, {
    status: 200,
    headers
  });
}
var FIDE_CYRILLIC_TO_LATIN = {
  "\u0430": "a",
  "\u0431": "b",
  "\u0432": "v",
  "\u0433": "g",
  "\u0434": "d",
  "\u0435": "e",
  "\u0451": "yo",
  "\u0436": "zh",
  "\u0437": "z",
  "\u0438": "i",
  "\u0439": "y",
  "\u043A": "k",
  "\u043B": "l",
  "\u043C": "m",
  "\u043D": "n",
  "\u043E": "o",
  "\u043F": "p",
  "\u0440": "r",
  "\u0441": "s",
  "\u0442": "t",
  "\u0443": "u",
  "\u0444": "f",
  "\u0445": "h",
  "\u0446": "ts",
  "\u0447": "ch",
  "\u0448": "sh",
  "\u0449": "sht",
  "\u044A": "a",
  "\u044B": "y",
  "\u044C": "",
  "\u044D": "e",
  "\u044E": "yu",
  "\u044F": "ya",
  "\u0456": "i",
  "\u0457": "yi",
  "\u0454": "ye",
  "\u0491": "g"
};
function decodeHtmlEntities(input) {
  return String(input || "").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#0*39;|&apos;/gi, "'").replace(/&nbsp;/gi, " ").replace(/&#(\d+);/g, (_, code) => {
    const n = Number.parseInt(code, 10);
    return Number.isFinite(n) && n > 0 ? String.fromCodePoint(n) : "";
  }).replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
    const n = Number.parseInt(hex, 16);
    return Number.isFinite(n) && n > 0 ? String.fromCodePoint(n) : "";
  });
}
function transliterateCyrillicToLatin(value) {
  let out = "";
  for (const ch of String(value || "")) {
    const lower = ch.toLowerCase();
    const mapped = FIDE_CYRILLIC_TO_LATIN[lower];
    if (mapped !== void 0) {
      out += ch !== lower && mapped ? mapped[0].toUpperCase() + mapped.slice(1) : mapped;
    } else {
      out += ch;
    }
  }
  return out;
}
function foldFideToken(value) {
  return String(value || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}
function tokenizeFideName(value) {
  return String(value || "").replace(/[,/]+/g, " ").trim().split(/\s+/).map((t) => t.trim()).filter(Boolean);
}
function fideTokenVariants(token) {
  const base = foldFideToken(transliterateCyrillicToLatin(token));
  if (!base) return [];
  const variants = /* @__PURE__ */ new Set([base, foldFideToken(token)]);
  if (base.startsWith("c")) variants.add("k" + base.slice(1));
  else if (base.startsWith("k")) variants.add("c" + base.slice(1));
  if (base.includes("shch")) variants.add(base.replace(/shch/g, "sht"));
  if (base.includes("sht")) variants.add(base.replace(/sht/g, "shch"));
  if (base.includes("kh")) variants.add(base.replace(/kh/g, "h"));
  return Array.from(variants).filter(Boolean);
}
function scoreFideDirectoryMatch(query, candidateName, candidateId, isNumeric) {
  if (isNumeric) {
    const idStr = String(candidateId || "");
    if (idStr === query) return 1e4;
    if (idStr.startsWith(query)) return 1e3;
    return -1;
  }
  const queryTokens = tokenizeFideName(query);
  const nameTokens = tokenizeFideName(candidateName).map(foldFideToken).filter(Boolean);
  if (!queryTokens.length || !nameTokens.length) return -1;
  const used = /* @__PURE__ */ new Set();
  let score = 0;
  for (const qt of queryTokens) {
    const variants = fideTokenVariants(qt);
    let bestIdx = -1;
    let bestScore = -1;
    for (let i = 0; i < nameTokens.length; i += 1) {
      if (used.has(i)) continue;
      const nt = nameTokens[i];
      for (const variant of variants) {
        let tokenScore = -1;
        if (nt === variant) tokenScore = 100;
        else if (variant.length >= 2 && nt.startsWith(variant)) tokenScore = 72;
        else if (variant.length >= 3 && nt.includes(variant)) tokenScore = 48;
        if (tokenScore > bestScore) {
          bestScore = tokenScore;
          bestIdx = i;
        }
      }
    }
    if (bestIdx < 0) return -1;
    used.add(bestIdx);
    score += bestScore;
  }
  if (queryTokens.length === nameTokens.length) score += 40;
  const fq = queryTokens.map((t) => foldFideToken(transliterateCyrillicToLatin(t))).sort();
  const fn = [...nameTokens].sort();
  if (fq.join(" ") === fn.join(" ")) score += 120;
  return score;
}
function cleanHtmlCell(cellHtml) {
  return decodeHtmlEntities(String(cellHtml || "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}
function parseFideSearchHtml(html) {
  const players = [];
  const rows = String(html || "").matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi);
  for (const rowMatch of rows) {
    const cells = [...rowMatch[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1]);
    if (cells.length < 8) continue;
    const fideId = Number.parseInt(cleanHtmlCell(cells[0]), 10);
    const name = cleanHtmlCell(cells[1]);
    if (!Number.isFinite(fideId) || fideId <= 0 || !name) continue;
    const title = cleanHtmlCell(cells[2]) || void 0;
    const fedMatch = cleanHtmlCell(cells[4]).toUpperCase().match(/\b([A-Z]{3})\b/);
    const federation = fedMatch ? fedMatch[1] : "";
    const parseRating = (cell) => {
      const m = cleanHtmlCell(cell).match(/\b(\d{3,4})\b/);
      return m ? Number.parseInt(m[1], 10) : 0;
    };
    const birthRaw = cells.length > 8 ? cleanHtmlCell(cells[8]) : "";
    const birthMatch = birthRaw.match(/\b((?:19|20)\d{2})\b/);
    players.push({
      fideId,
      name,
      federation,
      ...title ? { title } : {},
      ...birthMatch ? { birth: birthMatch[1] } : {},
      ratingStandard: parseRating(cells[5]),
      ratingRapid: parseRating(cells[6]),
      ratingBlitz: parseRating(cells[7])
    });
  }
  return players;
}
async function fetchFideHtmlSearch(query) {
  const targetUrl = `https://ratings.fide.com/incl_search_l.php?search=${encodeURIComponent(query)}&simple=1`;
  const init = {
    method: "GET",
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) ChessPublisher-FIDE-Relay/1.0",
      "X-Requested-With": "XMLHttpRequest",
      Referer: "https://ratings.fide.com/",
      Accept: "text/html,*/*;q=0.8"
    },
    cf: { cacheEverything: true, cacheTtl: 1800 }
  };
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
    init.signal = AbortSignal.timeout(6500);
  }
  const res = await fetch(targetUrl, init);
  if (!res.ok) throw new Error(`FIDE HTTP ${res.status}`);
  return parseFideSearchHtml(await res.text());
}
function normalizeLichessFidePlayer(raw) {
  if (!raw || typeof raw !== "object") return null;
  const fideId = Number(raw.id ?? raw.fideId ?? raw.fide_id ?? 0);
  const name = String(raw.name || "").trim();
  if (!Number.isFinite(fideId) || fideId <= 0 || !name) return null;
  const g = String(raw.gender || raw.sex || "").trim().toLowerCase();
  const gender = g === "m" ? "m" : g === "f" || g === "w" ? "f" : void 0;
  const year = raw.year ?? raw.birth ?? raw.birthday;
  return {
    fideId,
    name,
    federation: String(raw.federation ?? raw.country ?? raw.fed ?? "").trim().toUpperCase(),
    ...raw.title ? { title: String(raw.title).trim() } : {},
    ...gender ? { gender } : {},
    ...year !== void 0 && year !== null && String(year).trim() ? { birth: String(year).trim() } : {},
    ratingStandard: Number(raw.standard ?? raw.ratingStandard ?? raw.rating ?? 0) || 0,
    ratingRapid: Number(raw.rapid ?? raw.ratingRapid ?? 0) || 0,
    ratingBlitz: Number(raw.blitz ?? raw.ratingBlitz ?? 0) || 0
  };
}
async function fetchLichessFideSearch(query, isNumeric) {
  const targetUrl = isNumeric ? `https://lichess.org/api/fide/player/${encodeURIComponent(query)}` : `https://lichess.org/api/fide/player?q=${encodeURIComponent(query)}`;
  const init = {
    method: "GET",
    headers: {
      Accept: "application/json",
      "User-Agent": "ChessPublisher-FIDE-Relay/1.0"
    },
    cf: { cacheEverything: true, cacheTtl: 1800 }
  };
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
    init.signal = AbortSignal.timeout(6e3);
  }
  const res = await fetch(targetUrl, init);
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`Lichess HTTP ${res.status}`);
  const data = await res.json();
  const rows = Array.isArray(data) ? data : [data];
  return rows.map(normalizeLichessFidePlayer).filter(Boolean);
}
function mergeFideDirectoryPlayer(existing, incoming) {
  if (!existing) return { ...incoming };
  return {
    fideId: existing.fideId || incoming.fideId,
    name: existing.name || incoming.name,
    federation: existing.federation || incoming.federation || "",
    ...existing.title || incoming.title ? { title: existing.title || incoming.title } : {},
    ...existing.gender || incoming.gender ? { gender: existing.gender || incoming.gender } : {},
    ...existing.birth || incoming.birth ? { birth: existing.birth || incoming.birth } : {},
    ratingStandard: Number(existing.ratingStandard || 0) || Number(incoming.ratingStandard || 0) || 0,
    ratingRapid: Number(existing.ratingRapid || 0) || Number(incoming.ratingRapid || 0) || 0,
    ratingBlitz: Number(existing.ratingBlitz || 0) || Number(incoming.ratingBlitz || 0) || 0
  };
}
async function searchOfficialFideDirectory(request, env, url) {
  const origin = request.headers.get("Origin");
  if (origin !== null && origin !== "" && !isAllowedCorsOrigin(origin, env)) {
    throw new ApiError(403, "origin_not_allowed", "Request origin is not allowed.");
  }
  const rawQuery = (url.searchParams.get("q") || "").trim();
  const limit = Math.max(1, Math.min(60, Number.parseInt(url.searchParams.get("limit") || "30", 10) || 30));
  if (rawQuery.length < 2 || rawQuery.length > 120) {
    return json(
      request,
      { ok: false, error: "invalid_query", message: "Query must be between 2 and 120 characters." },
      400,
      { "Cache-Control": PRIVATE_NO_STORE },
      env
    );
  }
  const isNumeric = /^\d+$/.test(rawQuery);
  const latinQuery = transliterateCyrillicToLatin(rawQuery).trim() || rawQuery;
  let tasks;
  if (isNumeric) {
    tasks = [
      fetchLichessFideSearch(rawQuery, true),
      fetchFideHtmlSearch(rawQuery)
    ];
  } else {
    const tokens = tokenizeFideName(latinQuery);
    const fideQueries = [];
    const addFideQuery = (val) => {
      const clean = String(val || "").replace(/\s+/g, " ").trim();
      if (clean && !fideQueries.includes(clean) && fideQueries.length < 2) fideQueries.push(clean);
    };
    if (tokens.length <= 1) {
      addFideQuery(tokens[0] || latinQuery);
    } else {
      if (rawQuery.includes(",") && !/[\u0400-\u04FF]/.test(rawQuery)) {
        addFideQuery(rawQuery);
      }
      addFideQuery(`${tokens[tokens.length - 1]}, ${tokens.slice(0, -1).join(" ")}`);
      addFideQuery(tokens.join(" "));
    }
    const lichessQuery = tokens.length ? tokens.join(" ") : latinQuery;
    tasks = [
      ...fideQueries.map((q) => fetchFideHtmlSearch(q)),
      fetchLichessFideSearch(lichessQuery, false)
    ];
  }
  const settled = await Promise.allSettled(tasks);
  let anySucceeded = false;
  const merged = /* @__PURE__ */ new Map();
  for (const outcome of settled) {
    if (outcome.status === "fulfilled") {
      anySucceeded = true;
      for (const player of outcome.value) {
        merged.set(player.fideId, mergeFideDirectoryPlayer(merged.get(player.fideId), player));
      }
    }
  }
  if (!anySucceeded) {
    return json(
      request,
      { ok: false, error: "fide_search_upstream_failed", message: "FIDE directory search is temporarily unavailable." },
      502,
      { "Cache-Control": PRIVATE_NO_STORE },
      env
    );
  }
  const players = Array.from(merged.values()).map((player) => ({
    player,
    score: scoreFideDirectoryMatch(latinQuery, player.name, player.fideId, isNumeric)
  })).filter((item) => item.score >= 0).sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const ratingA = Math.max(a.player.ratingStandard || 0, a.player.ratingRapid || 0, a.player.ratingBlitz || 0);
    const ratingB = Math.max(b.player.ratingStandard || 0, b.player.ratingRapid || 0, b.player.ratingBlitz || 0);
    if (ratingB !== ratingA) return ratingB - ratingA;
    return String(a.player.name || "").localeCompare(String(b.player.name || ""));
  }).slice(0, limit).map((item) => item.player);
  return json(
    request,
    { ok: true, query: rawQuery, count: players.length, players },
    200,
    { "Cache-Control": "public, max-age=1800" },
    env
  );
}
async function requireBetaCreateKey(request, env) {
  const configuredCreateKey = String(
    env.HUB_BETA_CREATE_KEY || ""
  ).trim();
  if (!configuredCreateKey) {
    throw new ApiError(
      503,
      "creation_disabled",
      "Beta tournament creation is disabled."
    );
  }
  const suppliedCreateKey = String(
    request.headers.get("X-Beta-Key") || ""
  ).trim();
  if (!timingSafeEqual(
    suppliedCreateKey,
    configuredCreateKey
  )) {
    throw new ApiError(
      401,
      "invalid_beta_key",
      "Invalid beta creation key."
    );
  }
}
async function authenticateOrganizerToken(env, token, invalidStatus = 401) {
  const value = String(token || "").trim();
  if (value.length < 24 || value.length > 512) {
    throw new ApiError(
      invalidStatus,
      "invalid_organizer_token",
      "Organizer credential is missing or invalid."
    );
  }
  const tokenHash = await sha256Hex2(
    encodeUtf8(value)
  );
  const row = await env.DB.prepare(`
      SELECT
        c.id AS credential_id,
        c.organizer_id,
        c.label,
        o.display_name,
        o.user_id
      FROM organizer_credentials c
      JOIN organizers o
        ON o.id = c.organizer_id
      WHERE
        c.token_hash = ?
        AND c.revoked_at IS NULL
        AND o.disabled_at IS NULL
      LIMIT 1
    `).bind(tokenHash).first();
  if (!row) {
    throw new ApiError(
      invalidStatus,
      "invalid_organizer_token",
      "Organizer credential is missing or invalid."
    );
  }
  const now = (/* @__PURE__ */ new Date()).toISOString();
  await env.DB.prepare(`
    UPDATE organizer_credentials
    SET last_used_at = ?
    WHERE id = ?
  `).bind(
    now,
    row.credential_id
  ).run();
  return row;
}
async function organizerFromBearer(request, env) {
  return resolveAuthenticatedPrincipal(
    request,
    env,
    authenticateOrganizerToken
  );
}
async function requireTournamentOrganizer(request, env, tournament) {
  const ownerId = String(
    tournament.owner_id || ""
  ).trim();
  if (!ownerId) {
    return null;
  }
  const token = String(
    request.headers.get("X-Organizer-Token") || ""
  ).trim();
  if (!token) {
    throw new ApiError(
      401,
      "organizer_token_required",
      "Organizer credential is required for this tournament."
    );
  }
  const organizer = await authenticateOrganizerToken(
    env,
    token,
    403
  );
  if (!timingSafeEqual(
    String(
      organizer.organizer_id || ""
    ),
    ownerId
  )) {
    throw new ApiError(
      403,
      "organizer_not_owner",
      "This organizer does not own the tournament."
    );
  }
  return organizer;
}
async function createOrganizerBeta(request, env) {
  await requireBetaCreateKey(
    request,
    env
  );
  const body = await readJson(
    request,
    MAX_ORGANIZER_BYTES
  );
  const displayName = requiredText(
    body.displayName,
    "displayName",
    160
  );
  const label = optionalText(
    body.label || "Desktop API token",
    120
  ) || "Desktop API token";
  const organizerId = `org_${crypto.randomUUID().replace(/-/g, "")}`;
  const credentialId = `cred_${crypto.randomUUID().replace(/-/g, "")}`;
  const organizerToken = randomToken(32);
  const tokenHash = await sha256Hex2(
    encodeUtf8(
      organizerToken
    )
  );
  const tokenPrefix = organizerToken.slice(0, 8);
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const batch = await env.DB.batch([
    env.DB.prepare(`
        INSERT INTO organizers (
          id,
          display_name,
          created_at,
          disabled_at
        )
        VALUES (?, ?, ?, NULL)
      `).bind(
      organizerId,
      displayName,
      now
    ),
    env.DB.prepare(`
        INSERT INTO organizer_credentials (
          id,
          organizer_id,
          token_prefix,
          token_hash,
          label,
          created_at,
          last_used_at,
          revoked_at
        )
        VALUES (
          ?, ?, ?, ?, ?, ?,
          NULL,
          NULL
        )
      `).bind(
      credentialId,
      organizerId,
      tokenPrefix,
      tokenHash,
      label,
      now
    ),
    env.DB.prepare(`
        INSERT INTO organizer_audit (
          organizer_id,
          credential_id,
          action,
          details_json,
          created_at
        )
        VALUES (
          ?, ?,
          'organizer_created',
          ?, ?
        )
      `).bind(
      organizerId,
      credentialId,
      JSON.stringify({
        displayName,
        label,
        tokenPrefix
      }),
      now
    )
  ]);
  if (Number(batch?.[0]?.meta?.changes || 0) !== 1 || Number(batch?.[1]?.meta?.changes || 0) !== 1 || Number(batch?.[2]?.meta?.changes || 0) !== 1) {
    throw new ApiError(
      500,
      "organizer_create_failed",
      "Organizer could not be created."
    );
  }
  return json(
    request,
    {
      ok: true,
      organizer: {
        id: organizerId,
        displayName,
        credentialId,
        tokenPrefix,
        organizerToken
      }
    },
    201,
    {
      "Cache-Control": "no-store"
    }
  );
}
async function revokeOrganizerCredential(request, env, credentialId) {
  await requireBetaCreateKey(
    request,
    env
  );
  const id = requiredText(
    credentialId,
    "credentialId",
    160
  );
  if (!/^cred_[A-Za-z0-9]+$/.test(id)) {
    throw new ApiError(
      400,
      "invalid_credential_id",
      "Invalid organizer credential ID."
    );
  }
  const credential = await env.DB.prepare(`
      SELECT
        c.id,
        c.organizer_id,
        c.token_prefix,
        c.label,
        c.created_at,
        c.last_used_at,
        c.revoked_at,
        o.display_name
      FROM organizer_credentials c
      JOIN organizers o
        ON o.id = c.organizer_id
      WHERE c.id = ?
      LIMIT 1
    `).bind(id).first();
  if (!credential) {
    throw new ApiError(
      404,
      "organizer_credential_not_found",
      "Organizer credential was not found."
    );
  }
  if (credential.revoked_at) {
    return json(
      request,
      {
        ok: true,
        alreadyRevoked: true,
        credential: {
          id: credential.id,
          organizerId: credential.organizer_id,
          displayName: credential.display_name,
          tokenPrefix: credential.token_prefix,
          label: credential.label,
          revokedAt: credential.revoked_at
        }
      },
      200,
      {
        "Cache-Control": "no-store"
      }
    );
  }
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const batch = await env.DB.batch([
    env.DB.prepare(`
        UPDATE organizer_credentials
        SET revoked_at = ?
        WHERE
          id = ?
          AND revoked_at IS NULL
      `).bind(
      now,
      id
    ),
    env.DB.prepare(`
        INSERT INTO organizer_audit (
          organizer_id,
          credential_id,
          action,
          details_json,
          created_at
        )
        VALUES (
          ?, ?,
          'credential_revoked_by_admin',
          ?, ?
        )
      `).bind(
      credential.organizer_id,
      credential.id,
      JSON.stringify({
        tokenPrefix: credential.token_prefix,
        label: credential.label
      }),
      now
    )
  ]);
  if (Number(
    batch?.[0]?.meta?.changes || 0
  ) !== 1) {
    throw new ApiError(
      409,
      "organizer_credential_revoke_failed",
      "Organizer credential could not be revoked."
    );
  }
  return json(
    request,
    {
      ok: true,
      alreadyRevoked: false,
      credential: {
        id: credential.id,
        organizerId: credential.organizer_id,
        displayName: credential.display_name,
        tokenPrefix: credential.token_prefix,
        label: credential.label,
        revokedAt: now
      }
    },
    200,
    {
      "Cache-Control": "no-store"
    }
  );
}
async function listAdminTokenRegistry(request, env) {
  await requireBetaCreateKey(request, env);
  const organizerRows = await env.DB.prepare(`
      SELECT
        c.id AS token_id,
        c.organizer_id,
        o.display_name,
        c.token_prefix,
        c.label,
        c.created_at,
        c.last_used_at,
        c.revoked_at
      FROM organizer_credentials c
      JOIN organizers o
        ON o.id = c.organizer_id
      ORDER BY c.created_at DESC
      LIMIT 5000
    `).all();
  const participantRows = await env.DB.prepare(`
      SELECT
        id AS token_id,
        first_name,
        last_name,
        fide_id,
        token_prefix,
        label,
        created_at,
        last_used_at,
        revoked_at
      FROM participant_access_tokens
      ORDER BY created_at DESC
      LIMIT 5000
    `).all();
  const tournamentRows = await env.DB.prepare(`
      SELECT
        id AS tournament_id,
        public_slug,
        name,
        owner_id,
        local_key,
        created_at,
        updated_at,
        deleted_at,
        purge_after
      FROM tournaments
      WHERE manage_key_hash IS NOT NULL
      ORDER BY created_at DESC
      LIMIT 5000
    `).all();
  const organizers = Array.isArray(
    organizerRows?.results
  ) ? organizerRows.results.map(
    (row) => ({
      tokenType: "organizer",
      tokenId: row.token_id,
      organizerId: row.organizer_id,
      displayName: row.display_name,
      tokenPrefix: row.token_prefix,
      label: row.label,
      createdAt: row.created_at,
      lastUsedAt: row.last_used_at || null,
      revokedAt: row.revoked_at || null,
      active: !row.revoked_at
    })
  ) : [];
  const participants = Array.isArray(
    participantRows?.results
  ) ? participantRows.results.map(
    (row) => ({
      tokenType: "participant",
      tokenId: row.token_id,
      firstName: row.first_name,
      lastName: row.last_name,
      fideId: row.fide_id || null,
      tokenPrefix: row.token_prefix,
      label: row.label,
      createdAt: row.created_at,
      lastUsedAt: row.last_used_at || null,
      revokedAt: row.revoked_at || null,
      active: !row.revoked_at
    })
  ) : [];
  const tournamentManagement = Array.isArray(
    tournamentRows?.results
  ) ? tournamentRows.results.map(
    (row) => ({
      tokenType: "tournament_manage",
      tokenId: `manage-${row.tournament_id}`,
      tournamentId: row.tournament_id,
      publicSlug: row.public_slug,
      tournamentName: row.name,
      organizerId: row.owner_id || null,
      localKey: row.local_key || null,
      createdAt: row.created_at,
      updatedAt: row.updated_at || null,
      deletedAt: row.deleted_at || null,
      purgeAfter: row.purge_after || null,
      active: !row.deleted_at
    })
  ) : [];
  return json(
    request,
    {
      ok: true,
      generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
      security: {
        plaintextTokensReturned: false,
        note: "Server stores token hashes only. Full token values cannot be recovered from this registry."
      },
      counts: {
        organizer: organizers.length,
        participant: participants.length,
        tournamentManagement: tournamentManagement.length,
        activeOrganizer: organizers.filter(
          (item) => item.active
        ).length,
        activeParticipant: participants.filter(
          (item) => item.active
        ).length,
        activeTournamentManagement: tournamentManagement.filter(
          (item) => item.active
        ).length
      },
      organizers,
      participants,
      tournamentManagement
    },
    200,
    {
      "Cache-Control": "no-store"
    }
  );
}
async function createParticipantAccessToken(request, env) {
  await requireBetaCreateKey(
    request,
    env
  );
  const body = await readJson(
    request,
    MAX_PARTICIPANT_TOKEN_BYTES
  );
  const firstName = requiredText(
    body.firstName,
    "firstName",
    80
  );
  const lastName = requiredText(
    body.lastName,
    "lastName",
    80
  );
  const fideId = optionalText(
    body.fideId,
    32
  );
  const label = optionalText(
    body.label || "Participant access token",
    120
  ) || "Participant access token";
  if (fideId && !/^\d{4,16}$/.test(fideId)) {
    throw new ApiError(
      400,
      "invalid_fide_id",
      "FIDE ID must contain digits only."
    );
  }
  const participantTokenId = `ptok_${crypto.randomUUID().replace(/-/g, "")}`;
  const participantToken = `cp_part_${randomToken(32)}`;
  const tokenHash = await sha256Hex2(
    encodeUtf8(
      participantToken
    )
  );
  const tokenPrefix = participantToken.slice(
    0,
    16
  );
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const batch = await env.DB.batch([
    env.DB.prepare(`
        INSERT INTO participant_access_tokens (
          id,
          first_name,
          last_name,
          fide_id,
          token_prefix,
          token_hash,
          label,
          created_at,
          last_used_at,
          revoked_at
        )
        VALUES (
          ?, ?, ?, ?, ?, ?, ?, ?,
          NULL,
          NULL
        )
      `).bind(
      participantTokenId,
      firstName,
      lastName,
      fideId || null,
      tokenPrefix,
      tokenHash,
      label,
      now
    ),
    env.DB.prepare(`
        INSERT INTO participant_access_audit (
          participant_token_id,
          action,
          details_json,
          created_at
        )
        VALUES (
          ?,
          'created',
          ?,
          ?
        )
      `).bind(
      participantTokenId,
      JSON.stringify({
        firstName,
        lastName,
        fideId: fideId || null,
        tokenPrefix,
        label
      }),
      now
    )
  ]);
  if (Number(batch?.[0]?.meta?.changes || 0) !== 1 || Number(batch?.[1]?.meta?.changes || 0) !== 1) {
    throw new ApiError(
      500,
      "participant_token_create_failed",
      "Participant access token could not be created."
    );
  }
  return json(
    request,
    {
      ok: true,
      participant: {
        tokenId: participantTokenId,
        firstName,
        lastName,
        fideId: fideId || null,
        label,
        tokenPrefix,
        participantToken
      }
    },
    201,
    {
      "Cache-Control": "no-store"
    }
  );
}
async function authenticateParticipantToken(env, token, invalidStatus = 401) {
  const value = String(
    token || ""
  ).trim();
  if (value.length < 24 || value.length > 512) {
    throw new ApiError(
      invalidStatus,
      "invalid_participant_token",
      "Participant access token is missing or invalid."
    );
  }
  const tokenHash = await sha256Hex2(
    encodeUtf8(value)
  );
  const row = await env.DB.prepare(`
      SELECT
        id AS token_id,
        first_name,
        last_name,
        fide_id,
        label,
        token_prefix,
        created_at,
        last_used_at
      FROM participant_access_tokens
      WHERE
        token_hash = ?
        AND revoked_at IS NULL
      LIMIT 1
    `).bind(tokenHash).first();
  if (!row) {
    throw new ApiError(
      invalidStatus,
      "invalid_participant_token",
      "Participant access token is missing, revoked or invalid."
    );
  }
  const now = (/* @__PURE__ */ new Date()).toISOString();
  await env.DB.prepare(`
    UPDATE participant_access_tokens
    SET last_used_at = ?
    WHERE id = ?
  `).bind(
    now,
    row.token_id
  ).run();
  row.last_used_at = now;
  return row;
}
async function getParticipantMe(request, env) {
  const participant = await authenticateParticipantToken(
    env,
    bearerToken(request),
    401
  );
  return json(
    request,
    {
      ok: true,
      participant: {
        tokenId: participant.token_id,
        firstName: participant.first_name,
        lastName: participant.last_name,
        fideId: participant.fide_id || null,
        label: participant.label,
        tokenPrefix: participant.token_prefix,
        createdAt: participant.created_at,
        lastUsedAt: participant.last_used_at
      }
    },
    200,
    { "Cache-Control": "no-store" }
  );
}
async function revokeParticipantAccessToken(request, env, tokenId) {
  await requireBetaCreateKey(
    request,
    env
  );
  const id = requiredText(
    tokenId,
    "tokenId",
    96
  );
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const result = await env.DB.prepare(`
      UPDATE participant_access_tokens
      SET revoked_at = ?
      WHERE
        id = ?
        AND revoked_at IS NULL
    `).bind(
    now,
    id
  ).run();
  if (Number(
    result?.meta?.changes || 0
  ) !== 1) {
    throw new ApiError(
      404,
      "participant_token_not_found",
      "Participant token was not found or is already revoked."
    );
  }
  await env.DB.prepare(`
    INSERT INTO participant_access_audit (
      participant_token_id,
      action,
      details_json,
      created_at
    )
    VALUES (
      ?,
      'revoked',
      ?,
      ?
    )
  `).bind(
    id,
    JSON.stringify({
      revokedAt: now
    }),
    now
  ).run();
  return json(
    request,
    {
      ok: true,
      tokenId: id,
      revokedAt: now
    },
    200,
    { "Cache-Control": "no-store" }
  );
}
async function getOrganizerMe(request, env) {
  const organizer = await organizerFromBearer(
    request,
    env
  );
  const countRow = await env.DB.prepare(`
    SELECT COUNT(*) AS count
    FROM tournaments
    WHERE owner_id = ? AND (user_id IS NULL OR user_id = ?)
  `).bind(organizer.organizer_id, organizer.user_id).first();
  return json(
    request,
    {
      ok: true,
      organizer: {
        id: organizer.organizer_id,
        userId: organizer.user_id || null,
        displayName: organizer.display_name,
        credentialId: organizer.credential_id,
        label: organizer.label,
        tournamentCount: Number(
          countRow?.count || 0
        )
      }
    },
    200,
    { "Cache-Control": PRIVATE_NO_STORE },
    env
  );
}
async function listOrganizerTournaments(request, env) {
  const organizer = await organizerFromBearer(
    request,
    env
  );
  const result = await env.DB.prepare(`
    SELECT
      id,
      local_key,
      public_slug,
      name,
      status,
      current_revision,
      is_public,
      created_at,
      updated_at,
      published_at,
      deleted_at,
      purge_after
    FROM tournaments
    WHERE owner_id = ? AND (user_id IS NULL OR user_id = ?)
    ORDER BY updated_at DESC
    LIMIT 500
  `).bind(organizer.organizer_id, organizer.user_id).all();
  const tournaments = (result?.results || []).map((row) => ({
    id: row.id,
    localKey: row.local_key,
    publicSlug: row.public_slug,
    name: row.name,
    status: row.status,
    revision: Number(
      row.current_revision || 0
    ),
    isPublic: Number(
      row.is_public || 0
    ) === 1,
    deleted: !!row.deleted_at,
    deletedAt: row.deleted_at || null,
    purgeAfter: row.purge_after || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    publishedAt: row.published_at || null
  }));
  return json(
    request,
    {
      ok: true,
      organizer: {
        id: organizer.organizer_id,
        displayName: organizer.display_name
      },
      tournaments
    },
    200,
    { "Cache-Control": "no-store" }
  );
}
async function createOrganizerTournament(request, env, team = false) {
  const organizer = await organizerFromBearer(
    request,
    env
  );
  const body = await readJson(
    request,
    MAX_CREATE_BYTES
  );
  const localKey = requiredText(
    body.localKey,
    "localKey",
    180
  );
  if (team !== TEAM_LOCAL_KEY.test(localKey)) {
    throw new ApiError(400, "invalid_team_identity", "A team-specific local tournament key is required for this route.");
  }
  const name = requiredText(
    body.name,
    "name",
    240
  );
  const status = normalizeStatus(
    body.status || "draft"
  );
  const federation = normalizeFederation(
    body.federation || "FID"
  );
  const roundsDeclared = integerInRange(
    body.roundsDeclared,
    1,
    99,
    1
  );
  const existing = await env.DB.prepare(`
      SELECT
        id,
        public_slug,
        current_revision,
        deleted_at
      FROM tournaments
      WHERE
        owner_id = ?
        AND local_key = ?
      LIMIT 1
    `).bind(
    organizer.organizer_id,
    localKey
  ).first();
  if (existing && team && !existing.deleted_at) {
    return json(request, { ok: true, tournament: {
      id: existing.id, publicSlug: existing.public_slug, revision: Number(existing.current_revision || 0)
    } }, 200, { "Cache-Control": "no-store" });
  }
  if (existing) {
    throw new ApiError(
      409,
      "local_key_conflict",
      "This organizer already has a Hub tournament linked to that local tournament key."
    );
  }
  const id = team
    ? "hub_team_" + (await sha256Hex2(encodeUtf8(JSON.stringify([organizer.organizer_id, localKey])))).slice(0, 40)
    : `hub_${crypto.randomUUID().replace(/-/g, "")}`;
  const publicSlug = `${slugify(name)}-${randomHex(4)}`.slice(0, 120);
  const manageToken = randomToken(32);
  const manageKeyHash = await sha256Hex2(
    encodeUtf8(
      manageToken
    )
  );
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const isPublic = body.isPublic === false ? 0 : 1;
  const clientVersion = clientVersionFromRequest(
    request
  );
  const createDetails = JSON.stringify({
    publicSlug,
    localKey,
    isPublic: isPublic === 1,
    ownerBound: true
  });
  const batch = await env.DB.batch([
    env.DB.prepare(`
        INSERT INTO tournaments (
          id,
          public_slug,
          name,
          status,
          format,
          pairing_system,
          time_control,
          rating_type,
          fide_rated,
          federation,
          city,
          start_at,
          end_at,
          rounds_declared,
          latest_round,
          player_count,
          is_public,
          current_revision,
          current_checksum,
          current_object_key,
          snapshot_schema_version,
          manage_key_hash,
          created_at,
          updated_at,
          published_at,
          deleted_at,
          purge_after,
          deleted_prev_is_public,
          owner_id,
          user_id,
          local_key
        )
        VALUES (
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          0, 0, ?, 0, NULL, NULL, ?, ?, ?, ?, NULL,
          NULL, NULL, NULL, ?, ?, ?
        )
      `).bind(
      id,
      publicSlug,
      name,
      status,
      optionalText(
        body.format,
        120
      ),
      optionalText(
        body.pairingSystem,
        120
      ),
      optionalText(
        body.timeControl,
        120
      ),
      optionalText(
        body.ratingType,
        120
      ),
      body.fideRated === true ? 1 : 0,
      federation,
      optionalText(
        body.city,
        160
      ),
      isoOrNull(
        body.startAt
      ),
      isoOrNull(
        body.endAt
      ),
      roundsDeclared,
      isPublic,
      team ? TEAM_SCHEMA : SCHEMA_VERSION,
      manageKeyHash,
      now,
      now,
      organizer.organizer_id,
      organizer.user_id || null,
      localKey
    ),
    env.DB.prepare(`
        INSERT INTO tournament_audit (
          tournament_id,
          action,
          revision,
          client_version,
          details_json,
          created_at,
          organizer_id
        )
        VALUES (
          ?,
          'created',
          0,
          ?,
          ?,
          ?,
          ?
        )
      `).bind(
      id,
      clientVersion,
      createDetails,
      now,
      organizer.organizer_id
    )
  ]);
  if (Number(
    batch?.[0]?.meta?.changes || 0
  ) !== 1 || Number(
    batch?.[1]?.meta?.changes || 0
  ) !== 1) {
    throw new ApiError(
      500,
      "create_failed",
      "Tournament could not be created."
    );
  }
  return json(
    request,
    {
      ok: true,
      tournament: {
        id,
        publicSlug,
        revision: 0,
        ownerId: organizer.organizer_id,
        ownerBound: true,
        manageToken,
        publicPageUrl: `https://chess-publisher.org/tournaments?id=${encodeURIComponent(
          publicSlug
        )}`
      }
    },
    201,
    { "Cache-Control": "no-store" }
  );
}
async function createTournament(request, env) {
  const configuredCreateKey = String(
    env.HUB_BETA_CREATE_KEY || ""
  ).trim();
  if (!configuredCreateKey) {
    throw new ApiError(
      503,
      "creation_disabled",
      "Beta tournament creation is disabled."
    );
  }
  const suppliedCreateKey = String(
    request.headers.get(
      "X-Beta-Key"
    ) || ""
  ).trim();
  if (!timingSafeEqual(
    suppliedCreateKey,
    configuredCreateKey
  )) {
    throw new ApiError(
      401,
      "invalid_beta_key",
      "Invalid beta creation key."
    );
  }
  const body = await readJson(
    request,
    MAX_CREATE_BYTES
  );
  const name = requiredText(
    body.name,
    "name",
    240
  );
  const status = normalizeStatus(
    body.status || "draft"
  );
  const federation = normalizeFederation(
    body.federation || "FID"
  );
  const roundsDeclared = integerInRange(
    body.roundsDeclared,
    1,
    99,
    1
  );
  const id = `hub_${crypto.randomUUID().replace(/-/g, "")}`;
  const publicSlug = `${slugify(name)}-${randomHex(4)}`.slice(0, 120);
  const manageToken = randomToken(32);
  const manageKeyHash = await sha256Hex2(
    encodeUtf8(manageToken)
  );
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const isPublic = body.isPublic === false ? 0 : 1;
  const clientVersion = clientVersionFromRequest(
    request
  );
  const createDetails = JSON.stringify({
    publicSlug,
    isPublic: isPublic === 1
  });
  const batch = await env.DB.batch([
    env.DB.prepare(`
        INSERT INTO tournaments (
          id,
          public_slug,
          name,
          status,
          format,
          pairing_system,
          time_control,
          rating_type,
          fide_rated,
          federation,
          city,
          start_at,
          end_at,
          rounds_declared,
          latest_round,
          player_count,
          is_public,
          current_revision,
          current_checksum,
          current_object_key,
          snapshot_schema_version,
          manage_key_hash,
          created_at,
          updated_at,
          published_at,
          deleted_at,
          purge_after,
          deleted_prev_is_public
        )
        VALUES (
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          0, 0, ?, 0, NULL, NULL, ?, ?, ?, ?, NULL,
          NULL, NULL, NULL
        )
      `).bind(
      id,
      publicSlug,
      name,
      status,
      optionalText(
        body.format,
        120
      ),
      optionalText(
        body.pairingSystem,
        120
      ),
      optionalText(
        body.timeControl,
        120
      ),
      optionalText(
        body.ratingType,
        120
      ),
      body.fideRated === true ? 1 : 0,
      federation,
      optionalText(
        body.city,
        160
      ),
      isoOrNull(
        body.startAt
      ),
      isoOrNull(
        body.endAt
      ),
      roundsDeclared,
      isPublic,
      SCHEMA_VERSION,
      manageKeyHash,
      now,
      now
    ),
    env.DB.prepare(`
        INSERT INTO tournament_audit (
          tournament_id,
          action,
          revision,
          client_version,
          details_json,
          created_at
        )
        VALUES (
          ?,
          'created',
          0,
          ?,
          ?,
          ?
        )
      `).bind(
      id,
      clientVersion,
      createDetails,
      now
    )
  ]);
  if (Number(
    batch?.[0]?.meta?.changes || 0
  ) !== 1 || Number(
    batch?.[1]?.meta?.changes || 0
  ) !== 1) {
    throw new ApiError(
      500,
      "create_failed",
      "Tournament could not be created."
    );
  }
  return json(
    request,
    {
      ok: true,
      tournament: {
        id,
        publicSlug,
        revision: 0,
        manageToken,
        publicPageUrl: `https://chess-publisher.org/tournaments?id=${encodeURIComponent(
          publicSlug
        )}`
      }
    },
    201,
    {
      "Cache-Control": "no-store"
    }
  );
}
async function getManagedTournament(env, tournamentId) {
  const row = await env.DB.prepare(`
      SELECT
        id,
        public_slug,
        name,
        owner_id,
        user_id,
        local_key,
        manage_key_hash,
        is_public,
        current_revision,
        current_checksum,
        current_object_key,
        updated_at,
        deleted_at,
        purge_after,
        deleted_prev_is_public
      FROM tournaments
      WHERE id = ?
      LIMIT 1
    `).bind(tournamentId).first();
  if (!row) {
    throw new ApiError(
      404,
      "tournament_not_found",
      "Tournament not found."
    );
  }
  return row;
}
async function requireManageToken(request, env, tournament) {
  const manageToken = bearerToken(request);
  if (!manageToken) {
    throw new ApiError(
      401,
      "missing_manage_token",
      "Management token is required."
    );
  }
  const suppliedHash = await sha256Hex2(
    encodeUtf8(
      manageToken
    )
  );
  if (!timingSafeEqual(
    suppliedHash,
    String(
      tournament.manage_key_hash || ""
    )
  )) {
    throw new ApiError(
      403,
      "invalid_manage_token",
      "This credential does not own the tournament."
    );
  }
  const organizer = await requireTournamentOrganizer(
    request,
    env,
    tournament
  );
  return {
    manageToken,
    organizer
  };
}
async function requireOrganizerTournamentOwner(request, env, tournament) {
  const tournamentUserId = String(tournament.user_id || "").trim();
  const ownerId = String(tournament.owner_id || "").trim();
  if (!tournamentUserId && !ownerId) {
    throw new ApiError(
      403,
      "tournament_not_owner_bound",
      "This tournament is not linked to an organizer account."
    );
  }
  const organizer = await organizerFromBearer(request, env);
  if (!timingSafeEqual(String(organizer.organizer_id || ""), ownerId) || tournamentUserId && !timingSafeEqual(String(organizer.user_id || ""), tournamentUserId)) {
    throw new ApiError(
      403,
      "organizer_not_owner",
      "This organizer does not own the tournament."
    );
  }
  return organizer;
}
async function authorizeTournamentWrite(request, env, tournament, authMode = "managed") {
  if (authMode === "organizer") {
    return {
      manageToken: null,
      organizer: await requireOrganizerTournamentOwner(
        request,
        env,
        tournament
      )
    };
  }
  return requireManageToken(
    request,
    env,
    tournament
  );
}
function safeRegulationsFileName(value) {
  let name = String(value || "").trim();
  try {
    name = decodeURIComponent(name);
  } catch {
  }
  name = name.replace(
    /[\u0000-\u001f\u007f]/g,
    ""
  ).replace(
    /[\\/]/g,
    "_"
  ).trim();
  if (!name) {
    name = "tournament-regulations";
  }
  return Array.from(name).slice(0, 220).join("");
}
function safeUploadContentType2(value) {
  const type = String(value || "").split(";", 1)[0].trim().toLowerCase();
  return /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i.test(type) ? type : "application/octet-stream";
}
async function uploadRegulationsFile(request, env, tournamentId, authMode = "managed") {
  const tournament = await getManagedTournament(
    env,
    tournamentId
  );
  await authorizeTournamentWrite(
    request,
    env,
    tournament,
    authMode
  );
  if (tournament.deleted_at) {
    throw new ApiError(
      409,
      "tournament_deleted",
      "Deleted tournaments must be restored before uploading regulations."
    );
  }
  const declaredLength = Number(
    request.headers.get(
      "Content-Length"
    ) || 0
  );
  if (Number.isFinite(
    declaredLength
  ) && declaredLength > MAX_REGULATIONS_FILE_BYTES) {
    throw new ApiError(
      413,
      "regulations_file_too_large",
      "Regulations file exceeds the 20 MiB beta limit."
    );
  }
  const bytes = await readBytesStreamed(
    request,
    MAX_REGULATIONS_FILE_BYTES
  );
  if (!bytes.byteLength) {
    throw new ApiError(
      400,
      "empty_regulations_file",
      "Regulations file is empty."
    );
  }
  const name = safeRegulationsFileName(
    request.headers.get(
      "X-File-Name"
    )
  );
  const contentType = safeUploadContentType2(
    request.headers.get(
      "Content-Type"
    )
  );
  const uploadedAt = (/* @__PURE__ */ new Date()).toISOString();
  const objectKey = `tournaments/${tournament.id}/regulations/${Date.now()}-${randomHex(12)}.bin`;
  await b2UploadBytes(
    env,
    objectKey,
    bytes,
    contentType
  );
  return json(
    request,
    {
      ok: true,
      file: {
        name,
        contentType,
        size: bytes.byteLength,
        objectKey,
        uploadedAt,
        downloadUrl: `https://chess-publisher-hub-api-beta.kyamranbilyal.workers.dev/api/v1/public/tournaments/${encodeURIComponent(
          tournament.public_slug
        )}/regulations-file`
      }
    },
    201,
    { "Cache-Control": "no-store" }
  );
}
async function deleteTournament(request, env, tournamentId, authMode = "managed", ctx = null) {
  const tournament = await getManagedTournament(
    env,
    tournamentId
  );
  const auth = await authorizeTournamentWrite(
    request,
    env,
    tournament,
    authMode
  );
  const confirmation = String(
    request.headers.get(
      "X-Confirm-Delete"
    ) || ""
  ).trim();
  if (!timingSafeEqual(
    confirmation,
    String(
      tournament.public_slug || ""
    )
  )) {
    throw new ApiError(
      400,
      "delete_confirmation_required",
      "X-Confirm-Delete must exactly match the tournament public slug."
    );
  }
  if (tournament.deleted_at) {
    return json(
      request,
      {
        ok: true,
        alreadyDeleted: true,
        tournamentId: tournament.id,
        publicSlug: tournament.public_slug,
        deletedAt: tournament.deleted_at,
        purgeAfter: tournament.purge_after,
        recoveryDays: RECOVERY_DAYS
      },
      200,
      {
        "Cache-Control": "no-store"
      }
    );
  }
  const nowDate = /* @__PURE__ */ new Date();
  const now = nowDate.toISOString();
  const purgeAfter = new Date(
    nowDate.getTime() + RECOVERY_DAYS * 24 * 60 * 60 * 1e3
  ).toISOString();
  const previousPublic = Number(
    tournament.is_public || 0
  ) === 1 ? 1 : 0;
  const clientVersion = clientVersionFromRequest(
    request
  );
  const details = JSON.stringify({
    publicSlug: tournament.public_slug,
    previousPublic: previousPublic === 1,
    purgeAfter
  });
  const ownerClause = authMode === "organizer" ? tournament.user_id ? " AND user_id = ?" : " AND owner_id = ?" : "";
  const ownerBind = authMode === "organizer" ? [tournament.user_id ? auth.organizer.user_id : auth.organizer.organizer_id] : [];
  const batch = await env.DB.batch([
    env.DB.prepare(`
        UPDATE tournaments
        SET
          deleted_prev_is_public = is_public,
          is_public = 0,
          deleted_at = ?,
          purge_after = ?,
          updated_at = ?
        WHERE
          id = ?
          AND deleted_at IS NULL${ownerClause}
      `).bind(
      now,
      purgeAfter,
      now,
      tournament.id,
      ...ownerBind
    ),
    env.DB.prepare(`
        INSERT INTO tournament_audit (
          tournament_id,
          action,
          revision,
          client_version,
          details_json,
          created_at,
          organizer_id
        )
        SELECT
          ?,
          'deleted',
          ?,
          ?,
          ?,
          ?,
          ?
        WHERE EXISTS (
          SELECT 1
          FROM tournaments
          WHERE
            id = ?
            AND deleted_at = ?
        )
      `).bind(
      tournament.id,
      Number(
        tournament.current_revision || 0
      ),
      clientVersion,
      details,
      now,
      tournament.owner_id || null,
      tournament.id,
      now
    )
  ]);
  if (Number(
    batch?.[0]?.meta?.changes || 0
  ) !== 1 || Number(
    batch?.[1]?.meta?.changes || 0
  ) !== 1) {
    throw new ApiError(
      409,
      "delete_conflict",
      "Tournament delete state changed concurrently."
    );
  }
  await purgePublicTournamentCache(request.url, tournament, ctx);
  return json(
    request,
    {
      ok: true,
      deleted: true,
      tournamentId: tournament.id,
      publicSlug: tournament.public_slug,
      deletedAt: now,
      purgeAfter,
      recoveryDays: RECOVERY_DAYS,
      snapshotsPreserved: true
    },
    200,
    { "Cache-Control": PRIVATE_NO_STORE },
    env
  );
}
async function restoreTournament(request, env, tournamentId, authMode = "managed", ctx = null) {
  const tournament = await getManagedTournament(
    env,
    tournamentId
  );
  const auth = await authorizeTournamentWrite(
    request,
    env,
    tournament,
    authMode
  );
  if (!tournament.deleted_at) {
    return json(
      request,
      {
        ok: true,
        restored: false,
        alreadyActive: true,
        tournamentId: tournament.id,
        publicSlug: tournament.public_slug,
        revision: Number(
          tournament.current_revision || 0
        )
      },
      200,
      { "Cache-Control": "no-store" }
    );
  }
  const purgeAfterMs = Date.parse(
    tournament.purge_after || ""
  );
  if (Number.isFinite(
    purgeAfterMs
  ) && Date.now() > purgeAfterMs) {
    throw new ApiError(
      410,
      "recovery_expired",
      "The tournament recovery window has expired."
    );
  }
  const restorePublic = Number(
    tournament.deleted_prev_is_public || 0
  ) === 1 ? 1 : 0;
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const clientVersion = clientVersionFromRequest(
    request
  );
  const details = JSON.stringify({
    publicSlug: tournament.public_slug,
    restoredPublic: restorePublic === 1
  });
  const ownerClause = authMode === "organizer" ? tournament.user_id ? " AND user_id = ?" : " AND owner_id = ?" : "";
  const ownerBind = authMode === "organizer" ? [tournament.user_id ? auth.organizer.user_id : auth.organizer.organizer_id] : [];
  const batch = await env.DB.batch([
    env.DB.prepare(`
        UPDATE tournaments
        SET
          is_public = ?,
          deleted_at = NULL,
          purge_after = NULL,
          deleted_prev_is_public = NULL,
          updated_at = ?
        WHERE
          id = ?
          AND deleted_at IS NOT NULL${ownerClause}
      `).bind(
      restorePublic,
      now,
      tournament.id,
      ...ownerBind
    ),
    env.DB.prepare(`
        INSERT INTO tournament_audit (
          tournament_id,
          action,
          revision,
          client_version,
          details_json,
          created_at,
          organizer_id
        )
        SELECT
          ?,
          'restored',
          ?,
          ?,
          ?,
          ?,
          ?
        WHERE EXISTS (
          SELECT 1
          FROM tournaments
          WHERE
            id = ?
            AND deleted_at IS NULL
        )
      `).bind(
      tournament.id,
      Number(
        tournament.current_revision || 0
      ),
      clientVersion,
      details,
      now,
      tournament.owner_id || null,
      tournament.id
    )
  ]);
  if (Number(
    batch?.[0]?.meta?.changes || 0
  ) !== 1 || Number(
    batch?.[1]?.meta?.changes || 0
  ) !== 1) {
    throw new ApiError(
      409,
      "restore_conflict",
      "Tournament restore state changed concurrently."
    );
  }
  await purgePublicTournamentCache(request.url, tournament, ctx);
  return json(
    request,
    {
      ok: true,
      restored: true,
      tournamentId: tournament.id,
      publicSlug: tournament.public_slug,
      revision: Number(
        tournament.current_revision || 0
      ),
      isPublic: restorePublic === 1
    },
    200,
    { "Cache-Control": PRIVATE_NO_STORE },
    env
  );
}
async function publishSnapshot(request, env, tournamentId, authMode = "managed", ctx = null) {
  const row = await getManagedTournament(
    env,
    tournamentId
  );
  const auth = await authorizeTournamentWrite(
    request,
    env,
    row,
    authMode
  );
  if (row.deleted_at) {
    throw new ApiError(
      409,
      "tournament_deleted",
      "Deleted tournaments must be restored before publishing."
    );
  }
  const expectedHeader = request.headers.get(
    "X-Expected-Revision"
  );
  if (expectedHeader === null || !/^\d+$/.test(
    expectedHeader.trim()
  )) {
    throw new ApiError(
      400,
      "expected_revision_required",
      "X-Expected-Revision is required."
    );
  }
  const expectedRevision = Number(expectedHeader);
  const currentRevision = Number(
    row.current_revision || 0
  );
  if (expectedRevision !== currentRevision) {
    return json(
      request,
      {
        ok: false,
        error: "revision_conflict",
        currentRevision
      },
      409,
      {
        "Cache-Control": "no-store"
      }
    );
  }
  if (currentRevision > 0) {
    const updatedAtMs = Date.parse(
      row.updated_at || ""
    );
    if (Number.isFinite(
      updatedAtMs
    ) && Date.now() - updatedAtMs < MIN_PUBLISH_INTERVAL_MS) {
      return json(
        request,
        {
          ok: false,
          error: "publish_too_frequent"
        },
        429,
        {
          "Cache-Control": "no-store",
          "Retry-After": "2"
        }
      );
    }
  }
  const snapshot = await readJson(
    request,
    MAX_SNAPSHOT_BYTES
  );
  if (snapshot?.schemaVersion === TEAM_SCHEMA) {
    validateTeamSnapshot(snapshot);
    if (authMode !== "organizer" || row.local_key !== snapshot.tournament.localKey) {
      throw new ApiError(409, "team_identity_mismatch", "The snapshot belongs to a different team tournament.");
    }
  } else {
    if (TEAM_LOCAL_KEY.test(row.local_key || "")) {
      throw new ApiError(400, "team_schema_required", "This tournament requires a team snapshot.");
    }
    validateSnapshot(snapshot);
  }
  if (snapshot.publication?.hubTournamentId && snapshot.publication.hubTournamentId !== row.id) {
    throw new ApiError(
      409,
      "tournament_id_mismatch",
      "Snapshot belongs to another tournament."
    );
  }
  if (snapshot.publication?.publicSlug && snapshot.publication.publicSlug !== row.public_slug) {
    throw new ApiError(
      409,
      "public_slug_mismatch",
      "Snapshot public slug mismatch."
    );
  }
  const checksum = await sha256Hex2(
    encodeUtf8(
      JSON.stringify(
        canonicalState(snapshot)
      )
    )
  );
  if (checksum === row.current_checksum) {
    return json(
      request,
      {
        ok: true,
        unchanged: true,
        tournamentId: row.id,
        publicSlug: row.public_slug,
        revision: currentRevision,
        checksum
      },
      200,
      {
        "Cache-Control": "no-store"
      }
    );
  }
  const revision = currentRevision + 1;
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const storedSnapshot = structuredClone(snapshot);
  storedSnapshot.publication = {
    ...storedSnapshot.publication,
    hubTournamentId: row.id,
    publicSlug: row.public_slug,
    revision,
    generatedAt: now,
    previousRevision: currentRevision === 0 ? null : currentRevision,
    checksum
  };
  const storedBytes = encodeUtf8(
    JSON.stringify(
      storedSnapshot
    )
  );
  if (storedBytes.byteLength > MAX_SNAPSHOT_BYTES) {
    throw new ApiError(
      413,
      "snapshot_too_large",
      "Snapshot exceeds the 1 MiB beta limit."
    );
  }
  const objectKey = `tournaments/${row.id}/revisions/${String(revision).padStart(6, "0")}-${checksum.slice(0, 16)}.json`;
  await b2UploadJson(
    env,
    objectKey,
    storedBytes
  );
  const meta = snapshotMetadata(snapshot);
  const publishDetails = JSON.stringify({
    checksum,
    bytes: storedBytes.byteLength,
    objectKey
  });
  const publishOwnerClause = authMode === "organizer" ? row.user_id ? " AND user_id = ?" : " AND owner_id = ?" : "";
  const publishOwnerBind = authMode === "organizer" ? [row.user_id ? auth.organizer.user_id : auth.organizer.organizer_id] : [];
  const update = env.DB.prepare(`
      UPDATE tournaments

      SET
        name = ?,
        status = ?,
        format = ?,
        pairing_system = ?,
        time_control = ?,
        rating_type = ?,
        fide_rated = ?,
        federation = ?,
        city = ?,
        start_at = ?,
        end_at = ?,
        rounds_declared = ?,
        latest_round = ?,
        player_count = ?,
        current_revision = ?,
        current_checksum = ?,
        current_object_key = ?,
        snapshot_schema_version = ?,
        updated_at = ?,

        published_at =
          COALESCE(
            published_at,
            ?
          )

      WHERE
        id = ?
        AND current_revision = ?
        AND deleted_at IS NULL${publishOwnerClause}
    `).bind(
    meta.name,
    meta.status,
    meta.format,
    meta.pairingSystem,
    meta.timeControl,
    meta.ratingType,
    meta.fideRated ? 1 : 0,
    meta.federation,
    meta.city,
    meta.startAt,
    meta.endAt,
    meta.roundsDeclared,
    meta.latestRound,
    meta.playerCount,
    revision,
    checksum,
    objectKey,
    snapshot.schemaVersion,
    now,
    now,
    row.id,
    currentRevision,
    ...publishOwnerBind
  );
  const insertRevision = env.DB.prepare(`
      INSERT INTO publish_revisions (
        tournament_id,
        revision,
        checksum,
        object_key,
        snapshot_schema_version,
        client_version,
        bytes,
        created_at
      )

      SELECT
        ?, ?, ?, ?, ?, ?, ?, ?

      WHERE EXISTS (
        SELECT 1
        FROM tournaments

        WHERE
          id = ?
          AND current_revision = ?
          AND current_checksum = ?
          AND deleted_at IS NULL
      )
    `).bind(
    row.id,
    revision,
    checksum,
    objectKey,
    snapshot.schemaVersion,
    optionalText(
      snapshot.client?.version,
      80
    ) || "unknown",
    storedBytes.byteLength,
    now,
    row.id,
    revision,
    checksum
  );
  const audit = env.DB.prepare(`
      INSERT INTO tournament_audit (
        tournament_id,
        action,
        revision,
        client_version,
        details_json,
        created_at,
        organizer_id
      )

      SELECT
        ?,
        'published',
        ?,
        ?,
        ?,
        ?,
        ?

      WHERE EXISTS (
        SELECT 1
        FROM tournaments
        WHERE
          id = ?
          AND current_revision = ?
          AND current_checksum = ?
          AND deleted_at IS NULL
      )
    `).bind(
    row.id,
    revision,
    optionalText(
      snapshot.client?.version,
      80
    ) || "unknown",
    publishDetails,
    now,
    row.owner_id || null,
    row.id,
    revision,
    checksum
  );
  const batch = await env.DB.batch([
    update,
    insertRevision,
    audit
  ]);
  const updateChanges = Number(
    batch?.[0]?.meta?.changes || 0
  );
  const insertChanges = Number(
    batch?.[1]?.meta?.changes || 0
  );
  const auditChanges = Number(
    batch?.[2]?.meta?.changes || 0
  );
  if (updateChanges !== 1 || insertChanges !== 1 || auditChanges !== 1) {
    return json(
      request,
      {
        ok: false,
        error: "revision_conflict"
      },
      409,
      {
        "Cache-Control": "no-store"
      }
    );
  }
  await purgePublicTournamentCache(request.url, row, ctx);
  return json(
    request,
    {
      ok: true,
      unchanged: false,
      tournamentId: row.id,
      publicSlug: row.public_slug,
      revision,
      previousRevision: currentRevision,
      checksum,
      bytes: storedBytes.byteLength,
      publicPageUrl: `https://chess-publisher.org/tournaments?id=${encodeURIComponent(
        row.public_slug
      )}`
    },
    200,
    {
      "Cache-Control": PRIVATE_NO_STORE
    },
    env
  );
}
async function listPublicTournaments(request, env) {
  const result = await env.DB.prepare(`
      SELECT
        id,
        public_slug,
        name,
        status,
        format,
        time_control,
        federation,
        city,
        start_at,
        end_at,
        rounds_declared,
        latest_round,
        player_count,
        current_revision,
        updated_at

      FROM tournaments

      WHERE
        is_public = 1
        AND deleted_at IS NULL
        AND status <> 'draft'
        AND current_revision > 0

      ORDER BY

        CASE status
          WHEN 'playing'
            THEN 0
          WHEN 'registration'
            THEN 1
          WHEN 'finished'
            THEN 2
          ELSE 3
        END,

        COALESCE(
          start_at,
          updated_at
        ) DESC

      LIMIT 100
    `).all();
  return json(
    request,
    {
      schemaVersion: "1.0",
      updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
      tournaments: (result.results || []).map(
        directoryItem
      )
    },
    200,
    {
      "Cache-Control": PUBLIC_LIST_CACHE_CONTROL
    },
    env,
    { publicCacheable: true }
  );
}
async function getPublicTournament(request, env, idOrSlug, teamPage = false) {
  const row = await env.DB.prepare(`
      SELECT
        id,
        public_slug,
        name,
        status,
        format,
        time_control,
        federation,
        city,
        start_at,
        end_at,
        rounds_declared,
        latest_round,
        current_revision,
        current_checksum,
        current_object_key,
        updated_at

      FROM tournaments

      WHERE
        is_public = 1
        AND deleted_at IS NULL
        AND current_revision > 0
        AND (
          id = ?
          OR public_slug = ?
        )

      LIMIT 1
    `).bind(
    idOrSlug,
    idOrSlug
  ).first();
  if (!row) {
    throw new ApiError(
      404,
      "tournament_not_found",
      "Tournament not found."
    );
  }
  const etag = row.current_checksum ? `"${row.current_checksum}"` : null;
  if (etag && etagMatches(request, etag)) {
    return buildNotModifiedResponse(request, env, {
      cacheControl: PUBLIC_DETAIL_CACHE_CONTROL,
      etag
    });
  }
  if (!row.current_object_key) {
    throw new ApiError(
      502,
      "snapshot_unavailable",
      "Tournament snapshot is unavailable."
    );
  }
  const snapshot = await b2DownloadJson(
    env,
    row.current_object_key
  );
  if (!snapshot) {
    throw new ApiError(
      502,
      "snapshot_unavailable",
      "Tournament snapshot is unavailable."
    );
  }
  if (teamPage) {
    if (snapshot.schemaVersion !== TEAM_SCHEMA) throw new ApiError(404, "team_not_found", "Team tournament not found.");
    return new Response(teamPublicHtml(snapshot, row), { headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
      "X-Content-Type-Options": "nosniff"
    } });
  }
  if (snapshot.schemaVersion === TEAM_SCHEMA) {
    const team = snapshot.team || {};
    const locParts = [team.location?.city, team.location?.venue].filter(Boolean);
    const rosterCount = Array.isArray(team.teams)
      ? team.teams.reduce((count, item) => count + (Array.isArray(item.roster) ? item.roster.length : 0), 0)
      : 0;
    return json(request, {
      ...directoryItem(row),
      schemaVersion: TEAM_SCHEMA,
      team,
      boardCount: team.boardCount,
      teamCount: Array.isArray(team.teams) ? team.teams.length : 0,
      playerCount: rosterCount,
      ...(locParts.length ? { location: locParts.join(", ") } : {}),
      ...(team.ratingType ? { ratingType: team.ratingType } : {}),
      ...(typeof team.fideRated === "boolean" ? { fideRated: team.fideRated } : {}),
      ...(team.fideEventID ? { fideEventId: team.fideEventID } : {}),
      ...(team.pinBoard ? { pinBoard: { enabled: true, text: team.pinBoard, updatedAt: row.updated_at || null } } : {}),
      ...(team.staff ? { staff: team.staff } : {}),
      ...(team.contact ? { contact: team.contact } : {}),
      ...(team.contact?.website ? { website: team.contact.website, links: { website: team.contact.website } } : {}),
      ...(Array.isArray(team.tieBreakLabels) && team.tieBreakLabels.length ? { tieBreaks: team.tieBreakLabels } : {}),
      publicPageUrl: "https://chess-publisher.org/tournaments?id=" + encodeURIComponent(row.public_slug),
      teamPageUrl: "/api/v1/public/team-tournaments/" + encodeURIComponent(row.public_slug)
    }, 200, { "Cache-Control": "no-store" }, env);
  }
  return json(
    request,
    websiteModel(
      snapshot,
      row
    ),
    200,
    {
      "Cache-Control": PUBLIC_DETAIL_CACHE_CONTROL,
      ...etag ? { ETag: etag } : {}
    },
    env,
    { publicCacheable: true }
  );
}
async function getPublicRegulationsFile(request, env, idOrSlug) {
  const row = await env.DB.prepare(`
      SELECT
        id,
        public_slug,
        current_object_key
      FROM tournaments
      WHERE
        is_public = 1
        AND deleted_at IS NULL
        AND current_revision > 0
        AND (
          id = ?
          OR public_slug = ?
        )
      LIMIT 1
    `).bind(
    idOrSlug,
    idOrSlug
  ).first();
  if (!row || !row.current_object_key) {
    throw new ApiError(
      404,
      "regulations_file_not_found",
      "Published regulations file is unavailable."
    );
  }
  const snapshot = await b2DownloadJson(
    env,
    row.current_object_key
  );
  const attachment = snapshot?.tournament?.regulations?.attachment;
  const objectKey = String(
    attachment?.objectKey || ""
  ).trim();
  const expectedPrefix = `tournaments/${row.id}/regulations/`;
  if (!attachment || !objectKey.startsWith(
    expectedPrefix
  )) {
    throw new ApiError(
      404,
      "regulations_file_not_found",
      "Published regulations file is unavailable."
    );
  }
  const stored = await b2DownloadRaw(
    env,
    objectKey
  );
  if (!stored) {
    throw new ApiError(
      404,
      "regulations_file_not_found",
      "Published regulations file is unavailable."
    );
  }
  const name = safeRegulationsFileName(
    attachment.name || "tournament-regulations"
  );
  const asciiName = name.replace(
    /[^\x20-\x7e]/g,
    "_"
  ).replace(
    /["\\]/g,
    "_"
  );
  const contentType = safeUploadContentType2(
    attachment.contentType || stored.headers.get(
      "Content-Type"
    )
  );
  return new Response(
    stored.body,
    {
      status: 200,
      headers: responseHeaders(
        request,
        {
          "Content-Type": contentType,
          "Content-Disposition": `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(name)}`,
          "Content-Length": stored.headers.get(
            "Content-Length"
          ) || String(
            attachment.size || ""
          ),
          "Cache-Control": PUBLIC_FILE_CACHE_CONTROL,
          "X-Content-Type-Options": "nosniff"
        },
        env,
        { publicCacheable: true }
      )
    }
  );
}
const TEAM_SCHEMA = "team-1.0";
const TEAM_UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const TEAM_LOCAL_KEY = /^team-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const TEAM_RESULTS = new Set([
  "whiteWin", "blackWin", "draw", "whiteForfeitWin", "blackForfeitWin",
  "doubleForfeit", "whiteVacancyWin", "blackVacancyWin", "bothVacant"
]);

function validateTeamSnapshot(snapshot) {
  function check(condition, name) {
    if (!condition) throw new ApiError(400, "invalid_team_snapshot", "Invalid team snapshot field: " + name);
  }
  function object(value, keys, name) {
    check(value && typeof value === "object" && !Array.isArray(value) &&
      Object.keys(value).every(key => keys.includes(key)), name);
  }
  function array(value, limit, name) {
    check(Array.isArray(value) && value.length <= limit, name);
  }
  const int = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
  const uuid = value => typeof value === "string" && TEAM_UUID.test(value);
  const mark = (set, value, name) => { check(!set.has(value), name); set.add(value); };
  const federation = value => {
    check(typeof value === "string" && /^[A-Z]{3}$/.test(value), "federation");
  };
  function player(value) {
    object(value, ["id", "name", "federation", "fideID", "rating"], "player");
    check(uuid(value.id), "player.id");
    requiredText(value.name, "player.name", 300);
    federation(value.federation);
    check(value.fideID == null || int(value.fideID, 1, Number.MAX_SAFE_INTEGER), "fideID");
    check(value.rating == null || int(value.rating, 1, 4000), "rating");
  }
  function points(value, maxGP, maxMP) {
    object(value, ["gameHalves", "matchPoints"], "points");
    check(int(value.gameHalves, 0, maxGP) && int(value.matchPoints, 0, maxMP), "points");
  }
  object(snapshot, ["schemaVersion", "client", "publication", "team"], "snapshot");
  object(snapshot.client, ["product", "version"], "client");
  check(snapshot.client.product === PRODUCT, "client.product");
  requiredText(snapshot.client.version, "client.version", 80);
  object(snapshot.publication, ["hubTournamentId", "publicSlug"], "publication");
  const team = snapshot.team;
  const optText = (value, limit, name) => {
    check(value == null || (typeof value === "string" && value.length <= limit), name);
  };
  object(team, ["schemaVersion", "localEventID", "name", "start", "end", "timeZone", "format", "boardCount",
    "roundCount", "rankingRound", "primary", "swissBye", "teams", "rounds", "standings", "rankingRules",
    "federation", "location", "timeControl", "ratingType", "fideRated", "fideEventID", "pinBoard",
    "staff", "contact", "schedule", "regulations", "tieBreakLabels"], "team");
  check(team.schemaVersion === TEAM_SCHEMA && uuid(team.localEventID), "team identity");
  requiredText(team.name, "name", 240);
  check(isoOrNull(team.start) !== null, "start");
  check(team.end == null || isoOrNull(team.end) !== null, "end");
  requiredText(team.timeZone, "timeZone", 80);
  if (team.federation != null) federation(team.federation);
  if (team.location != null) {
    object(team.location, ["city", "venue"], "location");
    optText(team.location.city, 160, "location.city");
    optText(team.location.venue, 240, "location.venue");
  }
  optText(team.timeControl, 120, "timeControl");
  optText(team.ratingType, 60, "ratingType");
  check(team.fideRated == null || typeof team.fideRated === "boolean", "fideRated");
  optText(team.fideEventID, 40, "fideEventID");
  optText(team.pinBoard, 2000, "pinBoard");
  if (team.staff != null) {
    object(team.staff, ["organizer", "director", "chiefArbiter", "deputyArbiter", "arbiters"], "staff");
    optText(team.staff.organizer, 200, "staff.organizer");
    optText(team.staff.director, 200, "staff.director");
    optText(team.staff.chiefArbiter, 200, "staff.chiefArbiter");
    optText(team.staff.deputyArbiter, 200, "staff.deputyArbiter");
    optText(team.staff.arbiters, 400, "staff.arbiters");
  }
  if (team.contact != null) {
    object(team.contact, ["website", "email", "phone"], "contact");
    optText(team.contact.website, 400, "contact.website");
    optText(team.contact.email, 200, "contact.email");
    optText(team.contact.phone, 80, "contact.phone");
  }
  if (team.schedule != null) {
    object(team.schedule, ["rounds", "registrationOpens", "registrationCloses", "technicalMeeting",
      "openingCeremony", "closingCeremony", "awardCeremony", "notes"], "schedule");
    if (team.schedule.rounds != null) {
      array(team.schedule.rounds, 99, "schedule.rounds");
      for (const slot of team.schedule.rounds) {
        object(slot, ["round", "start", "lineupDeadline", "note"], "schedule.round");
        check(int(slot.round, 1, team.roundCount) && isoOrNull(slot.start) !== null && isoOrNull(slot.lineupDeadline) !== null, "schedule.round");
        optText(slot.note, 240, "schedule.round.note");
      }
    }
    optText(team.schedule.registrationOpens, 120, "schedule.registrationOpens");
    optText(team.schedule.registrationCloses, 120, "schedule.registrationCloses");
    optText(team.schedule.technicalMeeting, 120, "schedule.technicalMeeting");
    optText(team.schedule.openingCeremony, 120, "schedule.openingCeremony");
    optText(team.schedule.closingCeremony, 120, "schedule.closingCeremony");
    optText(team.schedule.awardCeremony, 120, "schedule.awardCeremony");
    optText(team.schedule.notes, 1000, "schedule.notes");
  }
  if (team.regulations != null) {
    object(team.regulations, ["eligibility", "registrationDeadline", "defaultTime", "drawRules", "additional",
      "prizeFund", "entryFee", "mainPrizes", "specialPrizes", "attachment"], "regulations");
    optText(team.regulations.eligibility, 1000, "regulations.eligibility");
    optText(team.regulations.registrationDeadline, 200, "regulations.registrationDeadline");
    optText(team.regulations.defaultTime, 200, "regulations.defaultTime");
    optText(team.regulations.drawRules, 1000, "regulations.drawRules");
    optText(team.regulations.additional, 2000, "regulations.additional");
    optText(team.regulations.prizeFund, 200, "regulations.prizeFund");
    optText(team.regulations.entryFee, 200, "regulations.entryFee");
    optText(team.regulations.mainPrizes, 1000, "regulations.mainPrizes");
    optText(team.regulations.specialPrizes, 1000, "regulations.specialPrizes");
    if (team.regulations.attachment != null) {
      const att = team.regulations.attachment;
      object(att, ["name", "size", "contentType", "uploadedAt", "objectKey", "url", "downloadUrl", "sha256", "etag"], "regulations.attachment");
      requiredText(att.name, "regulations.attachment.name", 240);
      check(int(att.size, 0, 20 * 1024 * 1024), "regulations.attachment.size");
      optText(att.contentType, 160, "regulations.attachment.contentType");
      optText(att.uploadedAt, 80, "regulations.attachment.uploadedAt");
      optText(att.url, 500, "regulations.attachment.url");
      optText(att.downloadUrl, 500, "regulations.attachment.downloadUrl");
      optText(att.sha256, 128, "regulations.attachment.sha256");
      optText(att.etag, 128, "regulations.attachment.etag");
      if (att.objectKey != null) {
        const expectedPrefix = `tournaments/${snapshot.publication.hubTournamentId}/regulations/`;
        check(typeof att.objectKey === "string" && att.objectKey.startsWith(expectedPrefix) && !att.objectKey.includes(".."), "regulations.attachment.objectKey");
      }
    }
  }
  if (team.tieBreakLabels != null) {
    array(team.tieBreakLabels, 50, "tieBreakLabels");
    for (const label of team.tieBreakLabels) {
      requiredText(label, "tieBreakLabels[]", 80);
    }
  }
  check(int(team.roundCount, 1, 99) && int(team.boardCount, 1, 99) &&
    int(team.rankingRound, 0, team.roundCount), "rounds and boards");
  check(["matchPoints", "gamePoints"].includes(team.primary), "primary");
  object(team.format, ["swiss", "roundRobin"], "format");
  check(Object.keys(team.format).length === 1, "format");
  const swiss = Boolean(team.format.swiss);
  if (swiss) {
    object(team.format.swiss, ["rounds"], "swiss format");
    check(team.format.swiss.rounds === team.roundCount, "swiss rounds");
    if (team.swissBye != null) points(team.swissBye, team.boardCount * 2, 2);
  } else {
    object(team.format.roundRobin, ["cycles"], "round robin format");
    check(int(team.format.roundRobin.cycles, 1, 2) && team.swissBye == null, "cycles");
  }
  array(team.teams, 512, "teams");
  check(team.teams.length >= 2, "teams");
  const teamIDs = new Set();
  const players = new Set();
  team.teams.forEach((value, index) => {
    object(value, ["id", "number", "name", "federation", "roster"], "team entry");
    check(uuid(value.id) && value.number === index + 1, "team id and number");
    mark(teamIDs, value.id, "duplicate team");
    requiredText(value.name, "team.name", 300);
    federation(value.federation);
    array(value.roster, 150, "roster");
    for (const entry of value.roster) {
      player(entry);
      mark(players, entry.id, "duplicate roster player");
    }
  });
  array(team.rounds, team.roundCount, "rounds");
  let ranked = 0;
  let previousRound = 0;
  for (const round of team.rounds) {
    object(round, ["number", "closed", "matches", "unpaired"], "round");
    check(int(round.number, previousRound + 1, team.roundCount) && typeof round.closed === "boolean", "round state");
    previousRound = round.number;
    if (round.closed) ranked = round.number;
    array(round.matches, team.teams.length, "matches");
    array(round.unpaired, team.teams.length, "unpaired");
    const seenTeams = new Set();
    const tables = new Set();
    for (const match of round.matches) {
      object(match, ["fixture", "score", "boards"], "match");
      const fixture = match.fixture;
      object(fixture, ["id", "first", "second", "firstColour", "table"], "fixture");
      check(uuid(fixture.id) && int(fixture.table, 1, 512) &&
        ["white", "black"].includes(fixture.firstColour), "fixture");
      for (const id of [fixture.first, fixture.second]) {
        check(teamIDs.has(id), "match team");
        mark(seenTeams, id, "team appears twice in round");
      }
      mark(tables, fixture.table, "duplicate table");
      if (match.score != null) {
        object(match.score, ["first", "second"], "score");
        points(match.score.first, team.boardCount * 2, 2);
        points(match.score.second, team.boardCount * 2, 2);
      }
      check(!round.closed || match.score != null, "unsigned closed match");
      array(match.boards, team.boardCount, "boards");
      const boards = new Set();
      for (const board of match.boards) {
        object(board, ["number", "white", "black", "result"], "board");
        check(int(board.number, 1, team.boardCount), "board number");
        mark(boards, board.number, "duplicate board");
        if (board.white != null) player(board.white);
        if (board.black != null) player(board.black);
        check(board.result == null || (match.score != null && TEAM_RESULTS.has(board.result)), "board result");
      }
    }
    for (const entry of round.unpaired) {
      object(entry, ["team", "reason"], "unpaired team");
      check(teamIDs.has(entry.team) && ["swissBye", "rest", "absent", "withdrawn"].includes(entry.reason), "unpaired team");
      mark(seenTeams, entry.team, "unpaired team also paired");
    }
  }
  check(ranked === team.rankingRound, "ranking round");
  array(team.standings, team.teams.length, "standings");
  const listed = new Set();
  for (const entry of team.standings) {
    object(entry, ["teamID", "rank", "tied", "points", "tieBreakValues"], "standing");
    check(teamIDs.has(entry.teamID) && int(entry.rank, 1, team.teams.length) && typeof entry.tied === "boolean", "standing");
    mark(listed, entry.teamID, "duplicate standing");
    points(entry.points, ranked * team.boardCount * 2, ranked * 2);
    array(entry.tieBreakValues, 50, "tie-breaks");
    check(entry.tieBreakValues.every(value => value === null || Number.isFinite(value)), "tie-break values");
  }
  // The published standings hold the official rank and numeric values. Do not retain arbitrary
  // rule metadata from a client in the public snapshot.
  delete team.rankingRules;
  const locCity = team.location?.city || "";
  const locVenue = team.location?.venue || "";
  const regAttachment = team.regulations?.attachment || null;
  snapshot.tournament = {
    localKey: "team-" + team.localEventID.toLowerCase(), name: team.name,
    status: ranked === team.roundCount ? "finished" : team.rounds.length ? "playing" : "registration",
    format: swiss ? "Team Swiss" : "Team Round Robin",
    pairingSystem: swiss ? "Team Swiss" : "Berger",
    timeControl: team.timeControl || "",
    ratingType: team.ratingType || "",
    fideRated: Boolean(team.fideRated),
    location: { federation: team.federation || "FID", city: locCity, venue: locVenue },
    dates: { start: team.start, ...(team.end ? { end: team.end } : {}) },
    roundsDeclared: team.roundCount,
    ...(regAttachment ? { regulations: { attachment: regAttachment } } : {})
  };
}

function teamPublicHtml(snapshot, row) {
  const esc = value => String(value ?? "").replace(/[&<>"']/g, char =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  const team = snapshot.team;
  const names = new Map(team.teams.map(item => [item.id, item.name]));
  const score = item => item ? esc(item.matchPoints + " MP · " + item.gameHalves / 2 + " GP") : "Pending";
  const pinHtml = team.pinBoard
    ? "<aside style='border:1px solid #d97706;border-radius:8px;padding:.75rem 1rem;margin:1rem 0'><strong>Pin Board</strong><p style='margin:.35rem 0 0;white-space:pre-wrap'>" + esc(team.pinBoard) + "</p></aside>"
    : "";
  const standings = team.standings.map(item =>
    "<tr><td>" + esc(item.rank) + (item.tied ? "=" : "") + "</td><td>" + esc(names.get(item.teamID)) +
    "</td><td>" + esc(item.points.matchPoints) + "</td><td>" + esc(item.points.gameHalves / 2) + "</td></tr>").join("");
  const rounds = team.rounds.map(round => {
    const matches = round.matches.map(match => {
      const fixture = match.fixture;
      const boards = match.boards.map(board => "<li>" + esc(board.number) + ". " + esc(board.white?.name ?? "—") +
        " – " + esc(board.black?.name ?? "—") + " · " + esc(board.result ?? "Pending") + "</li>").join("");
      return "<details><summary>" + esc(fixture.table) + ". " + esc(names.get(fixture.first)) + " – " +
        esc(names.get(fixture.second)) + " · " + score(match.score?.first) + " / " + score(match.score?.second) +
        "</summary><ol>" + boards + "</ol></details>";
    }).join("");
    const unpaired = round.unpaired.map(item => "<li>" + esc(names.get(item.team)) + " · " + esc(item.reason) + "</li>").join("");
    return "<section><h2>Round " + esc(round.number) + "</h2>" + matches +
      (unpaired ? "<ul>" + unpaired + "</ul>" : "") + "</section>";
  }).join("");
  return "<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content='width=device-width, initial-scale=1'>" +
    "<title>" + esc(team.name) + " · Tournament Hub</title>" +
    "<style>body{font:1rem system-ui;max-width:60rem;margin:2rem auto;padding:0 1rem;color-scheme:light dark}" +
    "table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:.5rem;border-bottom:1px solid GrayText}" +
    "summary{cursor:pointer;padding:.4rem 0}section{margin-block:2rem}</style><main><h1>" + esc(team.name) +
    "</h1><p>" + esc(row.format) + "</p>" + pinHtml +
    (standings ? "<section><h2>Standings · Round " + esc(team.rankingRound) +
      "</h2><table><thead><tr><th>Rank</th><th>Team</th><th>MP</th><th>GP</th></tr></thead><tbody>" +
      standings + "</tbody></table></section>" : "") + rounds + "</main></html>";
}

function validateSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    throw new ApiError(
      400,
      "invalid_snapshot",
      "Snapshot must be a JSON object."
    );
  }
  if (snapshot.schemaVersion !== SCHEMA_VERSION) {
    throw new ApiError(
      400,
      "unsupported_schema",
      "Unsupported snapshot schema version."
    );
  }
  if (snapshot.client?.product !== PRODUCT || !optionalText(
    snapshot.client?.version,
    80
  )) {
    throw new ApiError(
      400,
      "invalid_client",
      "Invalid Chess-Publisher client metadata."
    );
  }
  if (!snapshot.publication || typeof snapshot.publication !== "object") {
    throw new ApiError(
      400,
      "invalid_publication",
      "Publication metadata is required."
    );
  }
  const tournament = snapshot.tournament;
  if (!tournament || typeof tournament !== "object") {
    throw new ApiError(
      400,
      "invalid_tournament",
      "Tournament data is required."
    );
  }
  requiredText(
    tournament.localKey,
    "tournament.localKey",
    300
  );
  requiredText(
    tournament.name,
    "tournament.name",
    240
  );
  normalizeStatus(
    tournament.status
  );
  normalizeFederation(
    tournament.location?.federation
  );
  integerInRange(
    tournament.roundsDeclared,
    1,
    99,
    null
  );
  if (!Array.isArray(
    snapshot.players
  ) || snapshot.players.length > 5e3) {
    throw new ApiError(
      400,
      "invalid_players",
      "Invalid players array."
    );
  }
  if (!Array.isArray(
    snapshot.rounds
  ) || snapshot.rounds.length > 99) {
    throw new ApiError(
      400,
      "invalid_rounds",
      "Invalid rounds array."
    );
  }
  if (!snapshot.standings || !Array.isArray(
    snapshot.standings.rows
  ) || !Array.isArray(
    snapshot.standings.tieBreaks
  )) {
    throw new ApiError(
      400,
      "invalid_standings",
      "Invalid standings object."
    );
  }
  if (!Array.isArray(
    snapshot.schedule
  )) {
    throw new ApiError(
      400,
      "invalid_schedule",
      "Invalid schedule array."
    );
  }
  const playerKeys = /* @__PURE__ */ new Set();
  for (const player of snapshot.players) {
    const key = requiredText(
      player?.key,
      "player.key",
      300
    );
    requiredText(
      player?.name,
      "player.name",
      300
    );
    normalizeFederation(
      player?.federation
    );
    if (playerKeys.has(key)) {
      throw new ApiError(
        400,
        "duplicate_player_key",
        `Duplicate player key: ${key}`
      );
    }
    playerKeys.add(key);
  }
  const roundNumbers = /* @__PURE__ */ new Set();
  for (const round of snapshot.rounds) {
    const roundNo = integerInRange(
      round?.round,
      1,
      99,
      null
    );
    if (roundNumbers.has(
      roundNo
    )) {
      throw new ApiError(
        400,
        "duplicate_round",
        `Duplicate round: ${roundNo}`
      );
    }
    roundNumbers.add(
      roundNo
    );
    if (!Array.isArray(
      round?.pairings
    ) || round.pairings.length > 5e3) {
      throw new ApiError(
        400,
        "invalid_pairings",
        `Invalid pairings in round ${roundNo}.`
      );
    }
    const boards = /* @__PURE__ */ new Set();
    for (const pairing of round.pairings) {
      const board = integerInRange(
        pairing?.board,
        1,
        1e4,
        null
      );
      if (boards.has(board)) {
        throw new ApiError(
          400,
          "duplicate_board",
          `Duplicate board ${board} in round ${roundNo}.`
        );
      }
      boards.add(board);
      for (const key of [
        pairing?.whiteKey,
        pairing?.blackKey
      ]) {
        if (key && !playerKeys.has(
          String(key)
        )) {
          throw new ApiError(
            400,
            "unknown_player_key",
            `Unknown player key: ${key}`
          );
        }
      }
    }
  }
  const standingsPlayers = /* @__PURE__ */ new Set();
  const tieBreakCount = snapshot.standings.tieBreaks.length;
  for (const row of snapshot.standings.rows) {
    const key = String(
      row?.playerKey || ""
    );
    if (!playerKeys.has(key)) {
      throw new ApiError(
        400,
        "unknown_standings_player",
        `Unknown standings player: ${key}`
      );
    }
    if (standingsPlayers.has(key)) {
      throw new ApiError(
        400,
        "duplicate_standings_player",
        `Duplicate standings player: ${key}`
      );
    }
    standingsPlayers.add(key);
    if (!Array.isArray(
      row.tieBreakValues
    ) || row.tieBreakValues.length !== tieBreakCount) {
      throw new ApiError(
        400,
        "tiebreak_mismatch",
        `Tie-break value count mismatch for ${key}.`
      );
    }
  }
}
function canonicalState(snapshot) {
  if (snapshot.schemaVersion === TEAM_SCHEMA) {
    return canonicalize({ schemaVersion: TEAM_SCHEMA, team: snapshot.team });
  }
  return canonicalize({
    schemaVersion: snapshot.schemaVersion,
    tournament: snapshot.tournament,
    players: snapshot.players,
    rounds: snapshot.rounds,
    standings: snapshot.standings,
    schedule: snapshot.schedule
  });
}
function canonicalize(value) {
  if (Array.isArray(value)) {
    return value.map(
      canonicalize
    );
  }
  if (value && typeof value === "object") {
    const output = {};
    for (const key of Object.keys(value).sort()) {
      output[key] = canonicalize(
        value[key]
      );
    }
    return output;
  }
  return value;
}
function snapshotMetadata(snapshot) {
  if (snapshot.schemaVersion === TEAM_SCHEMA) {
    const team = snapshot.team;
    return {
      name: team.name,
      status: snapshot.tournament.status,
      format: snapshot.tournament.format,
      pairingSystem: snapshot.tournament.pairingSystem,
      timeControl: optionalText(team.timeControl, 120),
      ratingType: optionalText(team.ratingType, 60),
      fideRated: Boolean(team.fideRated),
      federation: team.federation || "FID",
      city: optionalText(team.location?.city, 160),
      startAt: isoOrNull(team.start),
      endAt: isoOrNull(team.end),
      roundsDeclared: team.roundCount,
      latestRound: team.rounds.at(-1)?.number ?? 0,
      playerCount: team.teams.reduce((count, item) => count + item.roster.length, 0)
    };
  }
  const tournament = snapshot.tournament;
  const roundNos = (snapshot.rounds || []).map(
    (round) => Number(
      round.round || 0
    )
  );
  return {
    name: tournament.name,
    status: normalizeStatus(
      tournament.status
    ),
    format: optionalText(
      tournament.format,
      120
    ),
    pairingSystem: optionalText(
      tournament.pairingSystem,
      120
    ),
    timeControl: optionalText(
      tournament.timeControl,
      120
    ),
    ratingType: optionalText(
      tournament.ratingType,
      120
    ),
    fideRated: tournament.fideRated === true,
    federation: normalizeFederation(
      tournament.location?.federation
    ),
    city: optionalText(
      tournament.location?.city,
      160
    ),
    startAt: isoOrNull(
      tournament.dates?.start
    ),
    endAt: isoOrNull(
      tournament.dates?.end
    ),
    roundsDeclared: integerInRange(
      tournament.roundsDeclared,
      1,
      99,
      1
    ),
    latestRound: Math.max(
      0,
      Number(
        snapshot.standings?.round || 0
      ),
      ...roundNos
    ),
    playerCount: snapshot.players.length
  };
}
function directoryItem(row) {
  return {
    id: row.public_slug,
    hubTournamentId: row.id,
    slug: row.public_slug,
    name: row.name,
    status: websiteStatus(
      row.status
    ),
    location: row.city || "",
    federation: row.federation || "FID",
    date: formatDateRange(
      row.start_at,
      row.end_at
    ),
    format: row.format || "",
    timeControl: row.time_control || "",
    playerCount: Number(
      row.player_count || 0
    ),
    currentRound: Number(
      row.latest_round || 0
    ),
    rounds: Number(
      row.rounds_declared || 0
    ),
    revision: Number(
      row.current_revision || 0
    ),
    updatedAt: row.updated_at || null
  };
}
function websiteModel(snapshot, row) {
  const standingsRows = Array.isArray(
    snapshot.standings?.rows
  ) ? snapshot.standings.rows : [];
  const standingsByPlayer = new Map(
    standingsRows.map(
      (item) => [
        item.playerKey,
        item
      ]
    )
  );
  const playerMap = /* @__PURE__ */ new Map();
  const players = (snapshot.players || []).map(
    (player, index) => {
      const standing = standingsByPlayer.get(
        player.key
      ) || {};
      const item = {
        key: player.key,
        startNo: index + 1,
        rank: standing.rank ?? null,
        name: player.name,
        title: player.title || "",
        fideId: player.fideId || null,
        birth: player.birth || null,
        attendance: player.attendance || "present",
        joinedFromRound: Number(
          player.joinedFromRound || 1
        ),
        federation: player.federation || "FID",
        rating: Number(
          player.rating || 0
        ),
        points: Number(
          standing.points || 0
        ),
        tieBreakValues: Array.isArray(
          standing.tieBreakValues
        ) ? standing.tieBreakValues.slice() : [],
        tieBreak: Array.isArray(
          standing.tieBreakValues
        ) ? standing.tieBreakValues[0] ?? "" : ""
      };
      playerMap.set(
        player.key,
        item
      );
      return item;
    }
  );
  const pairings = {};
  for (const round of snapshot.rounds || []) {
    pairings[String(round.round)] = (round.pairings || []).map(
      (pairing) => ({
        board: pairing.board,
        white: pairing.whiteKey ? playerMap.get(
          pairing.whiteKey
        ) || emptyPlayer() : byePlayer(),
        black: pairing.blackKey ? playerMap.get(
          pairing.blackKey
        ) || emptyPlayer() : byePlayer(),
        result: pairing.result || "-"
      })
    );
  }
  const tournament = snapshot.tournament || {};
  const location = [
    tournament.location?.venue,
    tournament.location?.city
  ].filter(Boolean).join(", ");
  const regulationsSource = tournament.regulations && typeof tournament.regulations === "object" && !Array.isArray(
    tournament.regulations
  ) ? tournament.regulations : {};
  const attachmentSource = regulationsSource.attachment && typeof regulationsSource.attachment === "object" ? regulationsSource.attachment : null;
  const {
    attachment: _privateAttachment,
    ...regulationsPublic
  } = regulationsSource;
  const regulations = {
    ...regulationsPublic,
    attachment: attachmentSource?.objectKey ? {
      name: attachmentSource.name || "Tournament regulations",
      contentType: attachmentSource.contentType || "application/octet-stream",
      size: Number(
        attachmentSource.size || 0
      ),
      uploadedAt: attachmentSource.uploadedAt || null
    } : null
  };
  return {
    id: row.public_slug,
    hubTournamentId: row.id,
    slug: row.public_slug,
    name: tournament.name || row.name,
    status: websiteStatus(
      tournament.status || row.status
    ),
    location: location || row.city || "",
    federation: tournament.location?.federation || row.federation || "FID",
    date: formatDateRange(
      tournament.dates?.start || row.start_at,
      tournament.dates?.end || row.end_at
    ),
    format: tournament.format || row.format || "",
    timeControl: tournament.timeControl || row.time_control || "",
    pairingSystem: tournament.pairingSystem || "",
    ratingType: tournament.ratingType || "",
    fideRated: tournament.fideRated === true,
    staff: tournament.staff || {},
    contact: tournament.contact || {},
    links: tournament.links || {},
    scheduleInfo: tournament.scheduleMeta || {},
    schedule: Array.isArray(
      snapshot.schedule
    ) ? snapshot.schedule : [],
    regulations,
    tieBreaks: Array.isArray(
      snapshot.standings?.tieBreaks
    ) ? snapshot.standings.tieBreaks.map(
      (item, index) => ({
        key: String(
          item?.key || `tb-${index + 1}`
        ),
        label: String(
          item?.label || `TB${index + 1}`
        )
      })
    ) : [],
    tieBreakLabel: snapshot.standings?.tieBreaks?.[0]?.label || "TB",
    rounds: Number(
      tournament.roundsDeclared || row.rounds_declared || 0
    ),
    currentRound: Number(
      snapshot.standings?.round || row.latest_round || 0
    ),
    playerCount: players.length,
    players,
    pairings,
    revision: Number(
      row.current_revision || 0
    ),
    updatedAt: row.updated_at || snapshot.publication?.generatedAt || null
  };
}
function emptyPlayer() {
  return {
    name: "",
    rating: 0,
    points: 0
  };
}
function byePlayer() {
  return {
    name: "BYE",
    rating: 0,
    points: 0
  };
}
async function b2VerifyBucket(env, opts = {}) {
  const options = typeof opts === "boolean" ? { fresh: !opts } : opts;
  return defaultB2Client.verifyBucket(env, options);
}
async function b2UploadJson(env, fileName, bytes, opts = {}) {
  return defaultB2Client.uploadJson(env, fileName, bytes, typeof opts === "boolean" ? {} : opts);
}
async function b2UploadBytes(env, fileName, bytes, contentType = "application/octet-stream", opts = {}) {
  return defaultB2Client.uploadBytes(env, fileName, bytes, contentType, typeof opts === "boolean" ? {} : opts);
}
async function b2DownloadRaw(env, fileName) {
  return defaultB2Client.downloadRaw(env, fileName);
}
async function b2DownloadJson(env, fileName) {
  return defaultB2Client.downloadJson(env, fileName);
}
async function readJson(request, maxBytes) {
  return readJsonStreamed(request, maxBytes);
}
function bearerToken(request) {
  const match = String(
    request.headers.get(
      "Authorization"
    ) || ""
  ).match(
    /^Bearer\s+(.+)$/i
  );
  return match ? match[1].trim() : "";
}
function clientVersionFromRequest(request) {
  const value = optionalText(
    request.headers.get(
      "X-Client-Version"
    ),
    80
  );
  return value || null;
}
function requiredText(value, field, maxLength) {
  const text = String(
    value ?? ""
  ).trim();
  if (!text) {
    throw new ApiError(
      400,
      "missing_field",
      `${field} is required.`
    );
  }
  if (text.length > maxLength) {
    throw new ApiError(
      400,
      "field_too_long",
      `${field} is too long.`
    );
  }
  return text;
}
function optionalText(value, maxLength = 300) {
  return String(
    value ?? ""
  ).trim().slice(
    0,
    maxLength
  );
}
function normalizeStatus(value) {
  const status = String(
    value || ""
  ).trim().toLowerCase();
  if (![
    "draft",
    "registration",
    "playing",
    "finished"
  ].includes(status)) {
    throw new ApiError(
      400,
      "invalid_status",
      "Invalid tournament status."
    );
  }
  return status;
}
function normalizeFederation(value) {
  const federation = String(
    value || ""
  ).trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(
    federation
  )) {
    throw new ApiError(
      400,
      "invalid_federation",
      "Federation must be a three-letter code."
    );
  }
  return federation;
}
function integerInRange(value, min, max, fallback) {
  const number = Number.parseInt(
    value,
    10
  );
  if (!Number.isInteger(
    number
  )) {
    if (fallback !== null) {
      return fallback;
    }
    throw new ApiError(
      400,
      "invalid_integer",
      "Invalid integer value."
    );
  }
  if (number < min || number > max) {
    if (fallback !== null) {
      return Math.min(
        max,
        Math.max(
          min,
          number
        )
      );
    }
    throw new ApiError(
      400,
      "integer_out_of_range",
      "Integer value is out of range."
    );
  }
  return number;
}
function isoOrNull(value) {
  if (value === null || value === void 0 || value === "") {
    return null;
  }
  const date = new Date(value);
  if (Number.isNaN(
    date.getTime()
  )) {
    throw new ApiError(
      400,
      "invalid_date",
      "Invalid date/time value."
    );
  }
  return date.toISOString();
}
function slugify(value) {
  return String(
    value || ""
  ).normalize("NFKD").toLowerCase().replace(
    /[^a-z0-9]+/g,
    "-"
  ).replace(
    /^-+|-+$/g,
    ""
  ).slice(0, 90) || "tournament";
}
function randomHex(byteCount) {
  const bytes = new Uint8Array(
    byteCount
  );
  crypto.getRandomValues(
    bytes
  );
  return [...bytes].map(
    (byte) => byte.toString(16).padStart(
      2,
      "0"
    )
  ).join("");
}
function randomToken(byteCount) {
  const bytes = new Uint8Array(
    byteCount
  );
  crypto.getRandomValues(
    bytes
  );
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(
      byte
    );
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function encodeUtf8(value) {
  return new TextEncoder().encode(value);
}
async function sha256Hex2(bytes) {
  return digestHex2(
    "SHA-256",
    bytes
  );
}
async function digestHex2(algorithm, bytes) {
  const result = new Uint8Array(
    await crypto.subtle.digest(
      algorithm,
      bytes
    )
  );
  return [...result].map(
    (byte) => byte.toString(16).padStart(
      2,
      "0"
    )
  ).join("");
}
function timingSafeEqual(a, b) {
  a = String(a || "");
  b = String(b || "");
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}
function websiteStatus(status) {
  return status === "playing" ? "live" : status === "registration" ? "upcoming" : status === "finished" ? "completed" : "published";
}
function formatDateRange(start, end) {
  const a = start ? new Date(start) : null;
  const b = end ? new Date(end) : null;
  const valid = (date) => date && !Number.isNaN(
    date.getTime()
  );
  const format = (date) => new Intl.DateTimeFormat(
    "en-GB",
    {
      day: "2-digit",
      month: "short",
      year: "numeric",
      timeZone: "UTC"
    }
  ).format(date);
  if (valid(a) && valid(b)) {
    return a.toISOString().slice(0, 10) === b.toISOString().slice(0, 10) ? format(a) : `${format(a)} \u2013 ${format(b)}`;
  }
  if (valid(a)) {
    return format(a);
  }
  if (valid(b)) {
    return format(b);
  }
  return "";
}
function json(request, body, status = 200, extraHeaders = {}, env = null, options = {}) {
  const publicCacheable = Boolean(options?.publicCacheable);
  const baseHeaders = {
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    ...publicCacheable ? {} : { "Cache-Control": PRIVATE_NO_STORE },
    ...extraHeaders
  };
  return new Response(
    JSON.stringify(body),
    {
      status,
      headers: responseHeaders(request, baseHeaders, env, { publicCacheable })
    }
  );
}
function responseHeaders(request, extra = {}, env = null, options = {}) {
  return buildCorsHeaders(request, env, {
    publicCacheable: Boolean(options?.publicCacheable),
    extra
  });
}
export {
  HUB_LINEAGE_MARKERS,
  worker_default as default,
  resetStorageCaches
};
//# sourceMappingURL=hub-worker.js.map
