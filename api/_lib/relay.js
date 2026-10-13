const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const KEY_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/u;
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/u;
const MAX_REQUEST_BYTES = 128 * 1024;
const MAX_CIPHERTEXT_CHARS = 120 * 1024;
const MAX_POLL_RESULT_CIPHERTEXT_CHARS = 1024 * 1024;
const MAX_POLL_RPC_RESPONSE_BYTES = 1280 * 1024;
const MAX_JOB_TTL_MS = 10 * 60 * 1000;
const HPKE_SUITE = Object.freeze({
  kem: "DHKEM(X25519,HKDF-SHA256)",
  kdf: "HKDF-SHA256",
  aead: "AES-256-GCM",
  mode: "base",
});

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasExactKeys(value, keys) {
  return (
    isRecord(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}

function requestOrigin(req) {
  const value = req.headers?.origin;
  return typeof value === "string" ? value : null;
}

function allowedOrigins(env) {
  const origins = new Set(
    (env.RELAY_ALLOWED_ORIGINS || "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
  );
  // Capacitor's Android WebView uses https://localhost as its secure origin;
  // the custom Capacitor scheme remains in use by other native builds.
  origins.add("https://localhost");
  origins.add("capacitor://localhost");
  for (const key of ["VERCEL_URL", "VERCEL_PROJECT_PRODUCTION_URL"]) {
    const host = env[key]?.trim();
    if (host && !host.includes("/") && !host.includes(":")) {
      origins.add(`https://${host}`);
    }
  }
  return origins;
}

function applyHeaders(res, origin, env) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Vary", "Origin");
  if (origin && allowedOrigins(env).has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Authorization, Content-Type, Idempotency-Key",
    );
    res.setHeader("Access-Control-Max-Age", "600");
  }
}

function respond(res, status, value) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(value));
}

function errorResponse(res, status, code) {
  respond(res, status, { error: { code } });
}

function getSupabaseConfig(env) {
  let url;
  try {
    url = new URL(env.SUPABASE_URL || "");
  } catch {
    return null;
  }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    return null;
  }
  url.pathname = url.pathname.replace(/\/+$/u, "");
  const publishableKey = env.SUPABASE_PUBLISHABLE_KEY?.trim();
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (
    !publishableKey ||
    !serviceRoleKey ||
    serviceRoleKey === publishableKey ||
    serviceRoleKey.startsWith("sb_publishable_")
  ) {
    return null;
  }
  return { url, publishableKey, serviceRoleKey };
}

function bearerToken(req) {
  const header = req.headers?.authorization;
  if (typeof header !== "string" || header.length > 16_384) return null;
  const match = /^Bearer ([A-Za-z0-9_.-]{40,16384})$/u.exec(header);
  return match?.[1] ?? null;
}

async function readJsonBounded(response, maximumBytes) {
  const declaredLength = Number(response.headers?.get?.("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > maximumBytes)
    return undefined;
  const raw = await response.text();
  if (new TextEncoder().encode(raw).byteLength > maximumBytes) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

async function verifyUser(req, config, fetchImpl) {
  const token = bearerToken(req);
  if (!token) return null;
  let response;
  try {
    response = await fetchImpl(new URL("/auth/v1/user", config.url), {
      method: "GET",
      headers: {
        apikey: config.publishableKey,
        authorization: `Bearer ${token}`,
        accept: "application/json",
      },
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return { unavailable: true };
  }
  if (response.status === 401 || response.status === 403) return null;
  if (!response.ok) return { unavailable: true };
  const value = await readJsonBounded(response, 64 * 1024);
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    !UUID_PATTERN.test(value.id)
  ) {
    return { unavailable: true };
  }
  return { id: value.id };
}

function parseBody(req) {
  const length = Number(req.headers?.["content-length"]);
  if (Number.isFinite(length) && length > MAX_REQUEST_BYTES) return null;
  let value = req.body;
  if (typeof value === "string") {
    if (new TextEncoder().encode(value).byteLength > MAX_REQUEST_BYTES)
      return null;
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!isRecord(value)) return null;
  try {
    if (
      new TextEncoder().encode(JSON.stringify(value)).byteLength >
      MAX_REQUEST_BYTES
    )
      return null;
  } catch {
    return null;
  }
  return value;
}

function validateEnvelope(
  value,
  expectedKeyId,
  maxCiphertextChars = MAX_CIPHERTEXT_CHARS,
) {
  if (
    !hasExactKeys(value, [
      "version",
      "suite",
      "recipient_key_id",
      "enc",
      "ciphertext",
    ])
  ) {
    return false;
  }
  if (
    value.version !== 1 ||
    !hasExactKeys(value.suite, ["kem", "kdf", "aead", "mode"]) ||
    value.suite.kem !== HPKE_SUITE.kem ||
    value.suite.kdf !== HPKE_SUITE.kdf ||
    value.suite.aead !== HPKE_SUITE.aead ||
    value.suite.mode !== HPKE_SUITE.mode ||
    value.recipient_key_id !== expectedKeyId ||
    typeof value.enc !== "string" ||
    !BASE64URL_PATTERN.test(value.enc) ||
    value.enc.length > 256 ||
    typeof value.ciphertext !== "string" ||
    !BASE64URL_PATTERN.test(value.ciphertext) ||
    value.ciphertext.length > maxCiphertextChars
  ) {
    return false;
  }
  return true;
}

function validateEnqueueBody(value, nowMs) {
  const keys = [
    "version",
    "requestId",
    "deviceId",
    "clientKeyId",
    "pcKeyId",
    "expiresAt",
    "envelope",
  ];
  if (!hasExactKeys(value, keys) || value.version !== 1) return null;
  if (
    typeof value.requestId !== "string" ||
    !UUID_PATTERN.test(value.requestId) ||
    typeof value.deviceId !== "string" ||
    !UUID_PATTERN.test(value.deviceId) ||
    typeof value.clientKeyId !== "string" ||
    !KEY_ID_PATTERN.test(value.clientKeyId) ||
    typeof value.pcKeyId !== "string" ||
    !KEY_ID_PATTERN.test(value.pcKeyId) ||
    typeof value.expiresAt !== "string" ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/u.test(value.expiresAt) ||
    !validateEnvelope(value.envelope, value.pcKeyId)
  ) {
    return null;
  }
  const expiresAtMs = Date.parse(value.expiresAt);
  if (
    !Number.isFinite(expiresAtMs) ||
    expiresAtMs <= nowMs ||
    expiresAtMs > nowMs + MAX_JOB_TTL_MS
  ) {
    return null;
  }
  return {
    request_id: value.requestId,
    device_id: value.deviceId,
    client_key_id: value.clientKeyId,
    pc_key_id: value.pcKeyId,
    expires_at: value.expiresAt,
    envelope: value.envelope,
    request_hash: createHash("sha256")
      .update(
        JSON.stringify({
          device_id: value.deviceId,
          client_key_id: value.clientKeyId,
          pc_key_id: value.pcKeyId,
          expires_at: value.expiresAt,
          envelope: value.envelope,
        }),
      )
      .digest("hex"),
  };
}

function relayRequestId(req) {
  let parsed;
  try {
    parsed = new URL(req.url || "/api/relay/jobs", "https://relay.invalid");
  } catch {
    return null;
  }
  const values = parsed.searchParams.getAll("requestId");
  if (values.length !== 1 || !UUID_PATTERN.test(values[0])) return null;
  return values[0];
}

function relayQueryValues(req, keys) {
  let parsed;
  try {
    parsed = new URL(
      req.url || "/api/relay/client-keys",
      "https://relay.invalid",
    );
  } catch {
    return null;
  }
  for (const key of keys) {
    if (parsed.searchParams.getAll(key).length !== 1) return null;
  }
  return Object.fromEntries(
    keys.map((key) => [key, parsed.searchParams.get(key)]),
  );
}

async function callRpc(
  config,
  functionName,
  args,
  fetchImpl,
  maxResponseBytes = MAX_REQUEST_BYTES + 16 * 1024,
) {
  const response = await fetchImpl(
    new URL(`/rest/v1/rpc/${functionName}`, config.url),
    {
      method: "POST",
      headers: {
        apikey: config.serviceRoleKey,
        authorization: `Bearer ${config.serviceRoleKey}`,
        "content-type": "application/json",
        "accept-profile": "public",
        "content-profile": "public",
      },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!response.ok) return { ok: false };
  const data = await readJsonBounded(response, maxResponseBytes);
  return data === undefined ? { ok: false } : { ok: true, data };
}

function safeReceipt(value, { allowLargeSuccess = false } = {}) {
  const item = Array.isArray(value) ? value[0] : value;
  if (!isRecord(item)) return null;
  const requestId = item.request_id ?? item.requestId;
  const expiresAt = item.expires_at ?? item.expiresAt;
  if (
    typeof requestId !== "string" ||
    !UUID_PATTERN.test(requestId) ||
    ![
      "queued",
      "processing",
      "succeeded",
      "failed",
      "cancelled",
      "expired",
      "purged",
    ].includes(item.status)
  ) {
    return null;
  }
  const result = { requestId, status: item.status };
  if (typeof expiresAt === "string" && Number.isFinite(Date.parse(expiresAt))) {
    result.expiresAt = expiresAt;
  }
  if (item.duplicate === true) result.duplicate = true;
  if (
    typeof item.error_code === "string" &&
    /^[a-z0-9_]{1,64}$/u.test(item.error_code)
  ) {
    result.errorCode = item.error_code;
  }
  if (item.response_envelope !== null && item.response_envelope !== undefined) {
    if (
      !validateEnvelope(
        item.response_envelope,
        item.response_envelope.recipient_key_id,
        allowLargeSuccess && item.status === "succeeded"
          ? MAX_POLL_RESULT_CIPHERTEXT_CHARS
          : MAX_CIPHERTEXT_CHARS,
      )
    ) {
      return null;
    }
    result.envelope = item.response_envelope;
  }
  return result;
}

export async function handleRelayRequest(req, res, options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || fetch;
  const now = options.now || (() => Date.now());
  const origin = requestOrigin(req);
  applyHeaders(res, origin, env);

  if (origin && !allowedOrigins(env).has(origin)) {
    return errorResponse(res, 403, "origin_not_allowed");
  }
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    return res.end();
  }
  if (!["GET", "POST", "DELETE"].includes(req.method)) {
    res.setHeader("Allow", "GET, POST, DELETE, OPTIONS");
    return errorResponse(res, 405, "method_not_allowed");
  }

  const config = getSupabaseConfig(env);
  if (!config) return errorResponse(res, 503, "relay_not_configured");
  const auth = await verifyUser(req, config, fetchImpl);
  if (auth?.unavailable)
    return errorResponse(res, 503, "identity_provider_unavailable");
  if (!auth) return errorResponse(res, 401, "authentication_required");

  if (req.method === "POST") {
    const body = parseBody(req);
    const job = body && validateEnqueueBody(body, now());
    if (!job) return errorResponse(res, 400, "invalid_encrypted_job");
    if (!env.PC_RELAY_KEY_ID || job.pc_key_id !== env.PC_RELAY_KEY_ID) {
      return errorResponse(res, 503, "relay_pc_key_unavailable");
    }
    const result = await callRpc(
      config,
      "ai_relay_enqueue",
      {
        p_owner_id: auth.id,
        p_request_id: job.request_id,
        p_device_id: job.device_id,
        p_client_key_id: job.client_key_id,
        p_pc_key_id: job.pc_key_id,
        p_expires_at: job.expires_at,
        p_request_hash: job.request_hash,
        p_envelope: job.envelope,
      },
      fetchImpl,
    ).catch(() => ({ ok: false }));
    if (!result.ok) return errorResponse(res, 502, "relay_enqueue_failed");
    const receipt = safeReceipt(result.data);
    if (!receipt || receipt.requestId !== job.request_id) {
      return errorResponse(res, 502, "relay_invalid_receipt");
    }
    return respond(res, 202, receipt);
  }

  const requestId = relayRequestId(req);
  if (!requestId) return errorResponse(res, 400, "invalid_request_id");
  const isCancel = req.method === "DELETE";
  const result = await callRpc(
    config,
    isCancel ? "ai_relay_cancel" : "ai_relay_poll",
    { p_owner_id: auth.id, p_request_id: requestId },
    fetchImpl,
    isCancel ? MAX_REQUEST_BYTES + 16 * 1024 : MAX_POLL_RPC_RESPONSE_BYTES,
  ).catch(() => ({ ok: false }));
  if (!result.ok) return errorResponse(res, 502, "relay_request_failed");
  const receipt = safeReceipt(result.data, { allowLargeSuccess: !isCancel });
  if (!receipt || receipt.requestId !== requestId) {
    return errorResponse(res, 404, "relay_job_not_found");
  }
  return respond(res, 200, receipt);
}

export async function handleRelayClientKeyRequest(req, res, options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || fetch;
  const origin = requestOrigin(req);
  applyHeaders(res, origin, env);
  if (origin && !allowedOrigins(env).has(origin)) {
    return errorResponse(res, 403, "origin_not_allowed");
  }
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    return res.end();
  }
  if (!["POST", "DELETE"].includes(req.method)) {
    res.setHeader("Allow", "POST, DELETE, OPTIONS");
    return errorResponse(res, 405, "method_not_allowed");
  }

  const config = getSupabaseConfig(env);
  if (!config) return errorResponse(res, 503, "relay_not_configured");
  const auth = await verifyUser(req, config, fetchImpl);
  if (auth?.unavailable)
    return errorResponse(res, 503, "identity_provider_unavailable");
  if (!auth) return errorResponse(res, 401, "authentication_required");

  let args;
  let functionName;
  if (req.method === "POST") {
    const body = parseBody(req);
    if (
      !hasExactKeys(body, ["version", "deviceId", "keyId", "publicKey"]) ||
      body.version !== 1 ||
      typeof body.deviceId !== "string" ||
      !UUID_PATTERN.test(body.deviceId) ||
      typeof body.keyId !== "string" ||
      !KEY_ID_PATTERN.test(body.keyId) ||
      typeof body.publicKey !== "string" ||
      !/^[A-Za-z0-9_-]{43}$/u.test(body.publicKey)
    ) {
      return errorResponse(res, 400, "invalid_client_relay_key");
    }
    functionName = "ai_relay_register_client_key";
    args = {
      p_owner_id: auth.id,
      p_device_id: body.deviceId,
      p_key_id: body.keyId,
      p_public_key: body.publicKey,
    };
  } else {
    const query = relayQueryValues(req, ["deviceId", "keyId"]);
    if (
      !query ||
      !UUID_PATTERN.test(query.deviceId) ||
      !KEY_ID_PATTERN.test(query.keyId)
    ) {
      return errorResponse(res, 400, "invalid_client_relay_key");
    }
    functionName = "ai_relay_revoke_client_key";
    args = {
      p_owner_id: auth.id,
      p_device_id: query.deviceId,
      p_key_id: query.keyId,
    };
  }

  const result = await callRpc(config, functionName, args, fetchImpl).catch(
    () => ({ ok: false }),
  );
  if (!result.ok || !isRecord(result.data)) {
    return errorResponse(res, 502, "relay_key_operation_failed");
  }
  if (req.method === "POST") {
    if (
      result.data.status !== "active" ||
      result.data.device_id !== args.p_device_id ||
      result.data.key_id !== args.p_key_id
    ) {
      return errorResponse(res, 502, "relay_invalid_key_receipt");
    }
    return respond(res, 200, {
      deviceId: result.data.device_id,
      keyId: result.data.key_id,
      status: result.data.status,
    });
  }
  return respond(res, 200, { revoked: result.data.revoked === true });
}

export async function handleRelayPcKeyRequest(req, res, options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || fetch;
  const origin = requestOrigin(req);
  applyHeaders(res, origin, env);
  if (origin && !allowedOrigins(env).has(origin)) {
    return errorResponse(res, 403, "origin_not_allowed");
  }
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    return res.end();
  }
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET, OPTIONS");
    return errorResponse(res, 405, "method_not_allowed");
  }

  const config = getSupabaseConfig(env);
  if (!config) return errorResponse(res, 503, "relay_not_configured");
  const auth = await verifyUser(req, config, fetchImpl);
  if (auth?.unavailable)
    return errorResponse(res, 503, "identity_provider_unavailable");
  if (!auth) return errorResponse(res, 401, "authentication_required");

  const keyId = env.PC_RELAY_KEY_ID?.trim();
  const deviceId = env.PC_RELAY_DEVICE_ID?.trim();
  const publicKey = env.PC_RELAY_PUBLIC_KEY?.trim();
  if (
    !keyId ||
    !KEY_ID_PATTERN.test(keyId) ||
    !deviceId ||
    !UUID_PATTERN.test(deviceId) ||
    !publicKey ||
    !/^[A-Za-z0-9_-]{43}$/u.test(publicKey)
  ) {
    return errorResponse(res, 503, "relay_pc_key_unavailable");
  }
  return respond(res, 200, {
    version: 1,
    suite: HPKE_SUITE,
    deviceId,
    keyId,
    publicKey,
  });
}
import { createHash } from "node:crypto";
