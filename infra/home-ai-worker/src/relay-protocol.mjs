import { isLargeRelayResponseRead } from "../../../apps/client/src/app/core/relay-response-policy.mjs";
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);
const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);
const ROUTE_PREFIXES = [
  "/auth/profile",
  "/health",
  "/tasks",
  "/events",
  "/notes",
  "/reminders",
  "/device-sessions",
  "/conversations",
  "/runs",
  "/system-data/v1/files",
  "/system-data/v1/memory",
  "/system-data/v1/profile",
  "/system-data/v1/tasks",
  "/system-data/v1/events",
  "/system-data/v1/notes",
  "/audio",
];
const MAX_REQUEST_BYTES = 80 * 1024;
const MAX_RESPONSE_BYTES = 80 * 1024;
const MAX_AUDIO_CHUNK_RESPONSE_BYTES = 720 * 1024;

export class RelayDispatchError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "RelayDispatchError";
    this.code = code;
  }
}

export function validateSystemRelayRequest(value) {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      "version",
      "method",
      "path",
      "authorization",
      "headers",
      "body",
    ]) ||
    value.version !== 1 ||
    typeof value.method !== "string" ||
    !METHODS.has(value.method) ||
    typeof value.path !== "string" ||
    !isAllowedSystemPath(value.path) ||
    (value.authorization !== null &&
      (typeof value.authorization !== "string" ||
        !/^[A-Za-z0-9_.-]{40,16384}$/u.test(value.authorization))) ||
    !isRecord(value.headers) ||
    (value.body !== null && typeof value.body !== "string")
  ) {
    throw new RelayDispatchError(
      "worker_rejected",
      "Invalid System relay request.",
    );
  }

  const headerNames = Object.keys(value.headers);
  if (
    headerNames.some(
      (name) => name !== "Idempotency-Key" && name !== "Last-Event-ID",
    ) ||
    (value.headers["Idempotency-Key"] !== undefined &&
      (typeof value.headers["Idempotency-Key"] !== "string" ||
        !/^[A-Za-z0-9_.:-]{1,128}$/u.test(value.headers["Idempotency-Key"]))) ||
    (value.headers["Last-Event-ID"] !== undefined &&
      (typeof value.headers["Last-Event-ID"] !== "string" ||
        !/^\d{1,10}$/u.test(value.headers["Last-Event-ID"])))
  ) {
    throw new RelayDispatchError(
      "worker_rejected",
      "Invalid forwarded headers.",
    );
  }

  if (value.body !== null) {
    if (new TextEncoder().encode(value.body).byteLength > MAX_REQUEST_BYTES) {
      throw new RelayDispatchError(
        "worker_rejected",
        "System request body is too large.",
      );
    }
    try {
      JSON.parse(value.body);
    } catch {
      throw new RelayDispatchError(
        "worker_rejected",
        "System request body must be JSON.",
      );
    }
  }

  const path = new URL(value.path, "http://127.0.0.1");
  if (value.method === "GET" && value.body !== null) {
    throw new RelayDispatchError(
      "worker_rejected",
      "GET requests cannot include a body.",
    );
  }
  return {
    method: value.method,
    path: `${path.pathname}${path.search}`,
    authorization: value.authorization,
    headers: value.headers,
    body: value.body,
  };
}

export function isAllowedSystemPath(rawPath) {
  if (
    typeof rawPath !== "string" ||
    rawPath.length < 2 ||
    rawPath.length > 2_048 ||
    !rawPath.startsWith("/") ||
    rawPath.startsWith("//") ||
    rawPath.includes("\\") ||
    rawPath.includes("#")
  ) {
    return false;
  }
  let parsed;
  try {
    parsed = new URL(rawPath, "http://127.0.0.1");
  } catch {
    return false;
  }
  const rawPathname = rawPath.split(/[?#]/u, 1)[0];
  if (rawPathname.includes("%") || parsed.pathname.includes("%")) {
    return false;
  }
  if (parsed.origin !== "http://127.0.0.1") return false;
  const segments = parsed.pathname.split("/").slice(1);
  if (
    segments.some(
      (segment) =>
        !segment ||
        segment === "." ||
        segment === ".." ||
        !/^[A-Za-z0-9_.:-]{1,128}$/u.test(segment),
    )
  ) {
    return false;
  }
  return ROUTE_PREFIXES.some(
    (prefix) =>
      parsed.pathname === prefix || parsed.pathname.startsWith(`${prefix}/`),
  );
}

export async function dispatchSystemRelayRequest(
  input,
  {
    systemBaseUrl = "http://127.0.0.1:3000",
    fetchImpl = fetch,
    signal = AbortSignal.timeout(8 * 60 * 1000),
    maxResponseBytes = null,
  } = {},
) {
  const request = validateSystemRelayRequest(input);
  const isAudioChunkRead = isLargeRelayResponseRead(
    request.method,
    request.path,
  );
  const routeLimit = isAudioChunkRead
    ? MAX_AUDIO_CHUNK_RESPONSE_BYTES
    : MAX_RESPONSE_BYTES;
  const responseLimit =
    maxResponseBytes === null
      ? routeLimit
      : Math.min(
          Number.isSafeInteger(maxResponseBytes) && maxResponseBytes >= 0
            ? maxResponseBytes
            : MAX_RESPONSE_BYTES,
          routeLimit,
        );
  const base = parseLoopbackBaseUrl(systemBaseUrl);
  const url = new URL(request.path, `${base.origin}/`);
  if (url.origin !== base.origin) {
    throw new RelayDispatchError(
      "worker_rejected",
      "System URL escaped loopback.",
    );
  }

  const headers = new Headers();
  if (request.authorization !== null) {
    headers.set("Authorization", `Bearer ${request.authorization}`);
  }
  if (request.body !== null) headers.set("Content-Type", "application/json");
  if (request.headers["Idempotency-Key"]) {
    headers.set("Idempotency-Key", request.headers["Idempotency-Key"]);
  }
  if (request.headers["Last-Event-ID"]) {
    headers.set("Last-Event-ID", request.headers["Last-Event-ID"]);
  }

  let response;
  try {
    response = await fetchImpl(url, {
      method: request.method,
      headers,
      body: request.body,
      signal,
      redirect: "error",
      cache: "no-store",
    });
  } catch (error) {
    if (
      signal?.aborted ||
      error?.name === "AbortError" ||
      error?.name === "TimeoutError"
    ) {
      throw new RelayDispatchError(
        "system_timeout",
        "System request timed out.",
      );
    }
    throw new RelayDispatchError(
      "system_unavailable",
      "Home System is unavailable.",
    );
  }

  const contentType =
    response.headers.get("content-type") ?? "application/octet-stream";
  if (!/^application\/(?:json|problem\+json)(?:\s*;|$)/iu.test(contentType)) {
    await response.body?.cancel().catch(() => undefined);
    if (/^text\/event-stream(?:\s*;|$)/iu.test(contentType)) {
      throw new RelayDispatchError(
        "worker_rejected",
        "System event streams must use bounded cursor batches over the relay.",
      );
    }
    throw new RelayDispatchError(
      "worker_rejected",
      "System response content type is unsupported.",
    );
  }
  if (isAudioChunkRead && !/^application\/json(?:\s*;|$)/iu.test(contentType)) {
    throw new RelayDispatchError(
      "worker_rejected",
      "Binary chunk response must be JSON.",
    );
  }
  const body = await readTextBounded(response, responseLimit, signal);
  return {
    version: 1,
    status: response.status,
    contentType,
    body,
  };
}

function parseLoopbackBaseUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new TypeError("SYSTEM_BASE_URL must be a loopback HTTP URL.");
  }
  if (
    url.protocol !== "http:" ||
    !LOOPBACK_HOSTS.has(url.hostname) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new TypeError("SYSTEM_BASE_URL must be a loopback HTTP URL.");
  }
  return url;
}

async function readTextBounded(response, maximumBytes, signal) {
  const contentLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maximumBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new RelayDispatchError(
      "worker_rejected",
      "System response is too large.",
    );
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      if (signal?.aborted) {
        throw new RelayDispatchError(
          "system_timeout",
          "System response timed out.",
        );
      }
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maximumBytes) {
        await reader.cancel().catch(() => undefined);
        throw new RelayDispatchError(
          "worker_rejected",
          "System response is too large.",
        );
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof RelayDispatchError) throw error;
    if (signal?.aborted || error?.name === "AbortError") {
      throw new RelayDispatchError(
        "system_timeout",
        "System response timed out.",
      );
    }
    throw new RelayDispatchError(
      "system_unavailable",
      "System response stream failed.",
    );
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

function hasExactKeys(value, expectedKeys) {
  return (
    Object.keys(value).length === expectedKeys.length &&
    expectedKeys.every((key) => Object.hasOwn(value, key))
  );
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
