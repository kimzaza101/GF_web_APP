import { Injectable, inject } from "@angular/core";
import {
  generateRelayKeyPair,
  openRelayJson,
  RELAY_AUDIO_RESPONSE_CIPHERTEXT_CHARS,
  RELAY_HPKE_SUITE,
  sealRelayPayload,
  type RelayContext,
  type RelayEnvelope,
} from "./relay-crypto.mjs";
import { AuthService } from "./auth.service";
import { isLargeRelayResponseRead } from "./relay-response-policy.mjs";
import {
  getSecureItem,
  initializeNativeSecureStorage,
  isNativePlatform,
  removeSecureItem,
  setSecureItem,
} from "./native-secure-storage";
import { RUNTIME_CONFIG } from "./runtime-config";
import {
  RELAY_FAST_START_WINDOW_MS,
  relayStatusPollDelayMs,
} from "./relay-poll-policy.mjs";

const RELAY_REQUEST_TTL_MS = 10 * 60 * 1000;
const RELAY_HTTP_TIMEOUT_MS = 30_000;
const RELAY_SYSTEM_REQUEST_TIMEOUT_MS = 30_000;
// Cold F5 synthesis has a 240s System deadline. Other requests keep their
// short deadline; audio gets time for synthesis plus encrypted relay delivery.
const RELAY_SPEECH_REQUEST_TIMEOUT_MS = 300_000;
const MAX_SYSTEM_REQUEST_BYTES = 80 * 1024;
const MAX_SYSTEM_RESPONSE_BYTES = 80 * 1024;
const MAX_AUDIO_CHUNK_RESPONSE_BYTES = 720 * 1024;
const CLIENT_KEY_STORAGE = "rev4-relay-client-key";
const DEVICE_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const KEY_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/u;

interface RelayClientKey {
  ownerId: string;
  deviceId: string;
  keyId: string;
  publicKey: string;
  privateKey: string;
}

interface PcRelayKey {
  version: 1;
  deviceId: string;
  keyId: string;
  publicKey: string;
  suite: {
    kem: string;
    kdf: string;
    aead: string;
    mode: string;
  };
}

interface RelayReceipt {
  requestId: string;
  status: string;
  expiresAt?: string;
  errorCode?: string;
  envelope?: RelayEnvelope;
}

interface SystemResponseEnvelope {
  version: 1;
  status: number;
  contentType: string;
  body: string;
}

@Injectable({ providedIn: "root" })
export class RelayNetworkService {
  private readonly config = inject(RUNTIME_CONFIG);
  private readonly auth = inject(AuthService);
  private readonly registrations = new Map<string, Promise<RelayClientKey>>();
  private browserKey: RelayClientKey | null = null;

  async requestSystem(
    deviceId: string,
    systemAccessToken: string | null,
    path: string,
    init: RequestInit = {},
  ): Promise<Response> {
    if (!DEVICE_ID_PATTERN.test(deviceId)) {
      throw new Error("รหัสอุปกรณ์สำหรับ relay ไม่ถูกต้อง");
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      throw new Error("ออฟไลน์ — เชื่อมต่ออินเทอร์เน็ตแล้วลองอีกครั้ง");
    }
    const user = await this.auth.getVerifiedUser();
    if (!user) throw new Error("กรุณาเข้าสู่ระบบอีกครั้ง");
    const relayAccessToken = await this.auth.getAccessToken();
    if (!relayAccessToken) throw new Error("กรุณาเข้าสู่ระบบอีกครั้ง");

    const abortSignal = init.signal ?? undefined;
    if (abortSignal?.aborted) throw abortError();

    const key = await this.getRegisteredKey(
      user.id,
      deviceId,
      relayAccessToken,
    );
    if (abortSignal?.aborted) throw abortError();
    const pcKey = await this.loadPcKey(relayAccessToken, abortSignal);
    if (abortSignal?.aborted) throw abortError();
    const requestId = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + RELAY_REQUEST_TTL_MS).toISOString();
    const requestContext: RelayContext = {
      schema: 1,
      request_id: requestId,
      owner_id: user.id,
      direction: "phone-to-pc-request",
      expires_at: expiresAt,
      recipient_device_id: pcKey.deviceId,
      recipient_key_id: pcKey.keyId,
    };
    const payload = serializeSystemRequest(path, systemAccessToken, init);
    const method = (init.method ?? "GET").toUpperCase();
    const requestTimeoutMs =
      method === "POST" && path === "/audio/synthesize"
        ? RELAY_SPEECH_REQUEST_TIMEOUT_MS
        : RELAY_SYSTEM_REQUEST_TIMEOUT_MS;
    const envelope = await sealRelayPayload(
      pcKey.publicKey,
      requestContext,
      JSON.stringify(payload),
    );
    if (abortSignal?.aborted) throw abortError();
    const requestDeadline = new AbortController();
    const requestSignal = abortSignal
      ? AbortSignal.any([abortSignal, requestDeadline.signal])
      : requestDeadline.signal;
    const requestTimer = setTimeout(
      () =>
        requestDeadline.abort(new RelayTransportTimeoutError(requestTimeoutMs)),
      requestTimeoutMs,
    );
    try {
      const queued = await this.sendJson<RelayReceipt>(
        "/api/relay/jobs",
        relayAccessToken,
        {
          method: "POST",
          body: JSON.stringify({
            version: 1,
            requestId,
            deviceId,
            clientKeyId: key.keyId,
            pcKeyId: pcKey.keyId,
            expiresAt,
            envelope,
          }),
          signal: requestSignal,
        },
      );
      if (queued.requestId !== requestId) {
        throw new Error("Relay queue returned another request ID");
      }
      if (requestSignal.aborted) throw requestSignal.reason;
      return await this.waitForSystemResponse({
        requestId,
        ownerId: user.id,
        deviceId,
        expiresAt,
        method,
        path,
        relayAccessToken,
        key,
        signal: requestSignal,
      });
    } catch (error) {
      if (
        requestSignal.aborted ||
        error instanceof RelayTransportTimeoutError
      ) {
        await this.cancel(requestId, relayAccessToken).catch(() => undefined);
      }
      if (abortSignal?.aborted) {
        throw abortError();
      }
      if (requestDeadline.signal.aborted) {
        throw requestDeadline.signal.reason ?? new RelayTransportTimeoutError();
      }
      throw error;
    } finally {
      clearTimeout(requestTimer);
    }
  }

  async revokeClientKey(deviceId: string): Promise<void> {
    if (!DEVICE_ID_PATTERN.test(deviceId)) return;
    const user = await this.auth.getVerifiedUser();
    const accessToken = await this.auth.getAccessToken();
    if (!user || !accessToken) return;
    const key = await this.readKey(user.id, deviceId);
    if (!key) return;
    await this.sendJson<{ revoked: boolean }>(
      `/api/relay/client-keys?deviceId=${encodeURIComponent(deviceId)}&keyId=${encodeURIComponent(key.keyId)}`,
      accessToken,
      { method: "DELETE" },
    );
    await this.removeKey();
  }

  private async waitForSystemResponse(args: {
    requestId: string;
    ownerId: string;
    deviceId: string;
    expiresAt: string;
    method: string;
    path: string;
    relayAccessToken: string;
    key: RelayClientKey;
    signal?: AbortSignal;
  }): Promise<Response> {
    let attempt = 0;
    let normalAttempt = 0;
    const pollingStartedAt = Date.now();
    while (Date.now() < Date.parse(args.expiresAt)) {
      if (args.signal?.aborted) throw abortError();
      const elapsedMs = Date.now() - pollingStartedAt;
      const inFastStartWindow = elapsedMs < RELAY_FAST_START_WINDOW_MS;
      await delay(
        relayStatusPollDelayMs({ attempt, elapsedMs, normalAttempt }),
        args.signal,
      );
      attempt += 1;
      if (!inFastStartWindow) normalAttempt += 1;
      const receipt = await this.sendJson<RelayReceipt>(
        `/api/relay/jobs?requestId=${encodeURIComponent(args.requestId)}`,
        args.relayAccessToken,
        { method: "GET", signal: args.signal },
      );
      if (receipt.requestId !== args.requestId) {
        throw new Error("Relay returned another request ID");
      }
      if (receipt.status === "failed") {
        throw new Error(
          `Home PC relay failed (${receipt.errorCode ?? "unknown"})`,
        );
      }
      if (["cancelled", "expired", "purged"].includes(receipt.status)) {
        throw new Error(`Home PC relay request ${receipt.status}`);
      }
      if (receipt.status !== "succeeded") continue;
      if (!receipt.envelope)
        throw new Error("Relay result is missing ciphertext");
      const context: RelayContext = {
        schema: 1,
        request_id: args.requestId,
        owner_id: args.ownerId,
        direction: "pc-to-phone-result",
        expires_at: args.expiresAt,
        recipient_device_id: args.deviceId,
        recipient_key_id: args.key.keyId,
      };
      const audioChunkRead = isLargeRelayResponseRead(args.method, args.path);
      const maxResponseBytes = audioChunkRead
        ? MAX_AUDIO_CHUNK_RESPONSE_BYTES
        : MAX_SYSTEM_RESPONSE_BYTES;
      const result = await openRelayJson(
        args.key.privateKey,
        receipt.envelope,
        context,
        audioChunkRead ? RELAY_AUDIO_RESPONSE_CIPHERTEXT_CHARS : 120 * 1024,
      );
      if (!isSystemResponseEnvelope(result, maxResponseBytes)) {
        throw new Error("Home PC relay returned an invalid response envelope");
      }
      const headers = new Headers();
      headers.set("Content-Type", result.contentType);
      if (
        result.status === 204 ||
        result.status === 205 ||
        result.status === 304
      ) {
        return new Response(null, { status: result.status, headers });
      }
      return new Response(result.body, { status: result.status, headers });
    }
    throw new Error("Home PC did not answer before the relay request expired");
  }

  private async getRegisteredKey(
    ownerId: string,
    deviceId: string,
    accessToken: string,
  ): Promise<RelayClientKey> {
    const storageKey = `${ownerId}/${deviceId}`;
    let registration = this.registrations.get(storageKey);
    if (!registration) {
      registration = this.createOrRestoreKey(ownerId, deviceId, accessToken);
      this.registrations.set(storageKey, registration);
    }
    try {
      const key = await registration;
      if (key.ownerId !== ownerId || key.deviceId !== deviceId) {
        this.registrations.delete(storageKey);
        return this.getRegisteredKey(ownerId, deviceId, accessToken);
      }
      return key;
    } catch (error) {
      this.registrations.delete(storageKey);
      throw error;
    }
  }

  private async createOrRestoreKey(
    ownerId: string,
    deviceId: string,
    accessToken: string,
  ): Promise<RelayClientKey> {
    let key = await this.readKey(ownerId, deviceId);
    if (!key) {
      const generated = await generateRelayKeyPair();
      key = {
        ownerId,
        deviceId,
        keyId: crypto.randomUUID(),
        ...generated,
      };
      await this.writeKey(key);
    }
    await this.sendJson("/api/relay/client-keys", accessToken, {
      method: "POST",
      body: JSON.stringify({
        version: 1,
        deviceId,
        keyId: key.keyId,
        publicKey: key.publicKey,
      }),
    });
    return key;
  }

  private async loadPcKey(
    accessToken: string,
    signal?: AbortSignal,
  ): Promise<PcRelayKey> {
    const value = await this.sendJson<unknown>(
      "/api/relay/pc-key",
      accessToken,
      { method: "GET", signal },
    );
    if (
      !isRecord(value) ||
      value["version"] !== 1 ||
      !isRecord(value["suite"]) ||
      value["suite"]["kem"] !== RELAY_HPKE_SUITE.kem ||
      value["suite"]["kdf"] !== RELAY_HPKE_SUITE.kdf ||
      value["suite"]["aead"] !== RELAY_HPKE_SUITE.aead ||
      value["suite"]["mode"] !== RELAY_HPKE_SUITE.mode ||
      typeof value["deviceId"] !== "string" ||
      !DEVICE_ID_PATTERN.test(value["deviceId"]) ||
      typeof value["keyId"] !== "string" ||
      !KEY_ID_PATTERN.test(value["keyId"]) ||
      typeof value["publicKey"] !== "string" ||
      !/^[A-Za-z0-9_-]{43}$/u.test(value["publicKey"])
    ) {
      throw new Error("Vercel did not return a valid Home PC relay key");
    }
    return value as unknown as PcRelayKey;
  }

  private async sendJson<T>(
    path: string,
    accessToken: string,
    init: RequestInit,
  ): Promise<T> {
    const url = new URL(path.replace(/^\//u, ""), `${this.config.apiBaseUrl}/`);
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${accessToken}`);
    headers.set("Content-Type", "application/json");
    const deadline = new AbortController();
    const timer = setTimeout(
      () => deadline.abort(new RelayTransportTimeoutError()),
      RELAY_HTTP_TIMEOUT_MS,
    );
    const signal = init.signal
      ? AbortSignal.any([init.signal, deadline.signal])
      : deadline.signal;
    try {
      signal.throwIfAborted();
      const operation = (async () => {
        const response = await fetch(url, {
          ...init,
          headers,
          signal,
          cache: "no-store",
        });
        const value: unknown = await response.json().catch(() => {
          signal.throwIfAborted();
          return null;
        });
        if (!response.ok) {
          throw new Error(
            relayError(
              value,
              `Vercel relay request failed (${response.status})`,
            ),
          );
        }
        return value as T;
      })();
      return await waitWithSignal(operation, signal);
    } finally {
      clearTimeout(timer);
    }
  }

  private async readKey(
    ownerId: string,
    deviceId: string,
  ): Promise<RelayClientKey | null> {
    if (!isNativePlatform) {
      return this.browserKey?.ownerId === ownerId &&
        this.browserKey.deviceId === deviceId
        ? this.browserKey
        : null;
    }
    const raw = await getSecureItem(CLIENT_KEY_STORAGE);
    if (!raw) return null;
    try {
      const value: unknown = JSON.parse(raw);
      if (
        isRecord(value) &&
        value["ownerId"] === ownerId &&
        value["deviceId"] === deviceId &&
        typeof value["keyId"] === "string" &&
        KEY_ID_PATTERN.test(value["keyId"]) &&
        typeof value["publicKey"] === "string" &&
        /^[A-Za-z0-9_-]{43}$/u.test(value["publicKey"]) &&
        typeof value["privateKey"] === "string" &&
        /^[A-Za-z0-9_-]{43}$/u.test(value["privateKey"])
      ) {
        return value as unknown as RelayClientKey;
      }
    } catch {
      // Discard unreadable or mismatched ephemeral key material below.
    }
    await this.removeKey();
    return null;
  }

  private async writeKey(key: RelayClientKey): Promise<void> {
    const raw = JSON.stringify(key);
    if (isNativePlatform) {
      await initializeNativeSecureStorage();
      await setSecureItem(CLIENT_KEY_STORAGE, raw);
    } else {
      this.browserKey = key;
    }
  }

  private async removeKey(): Promise<void> {
    if (isNativePlatform) {
      await initializeNativeSecureStorage();
      await removeSecureItem(CLIENT_KEY_STORAGE);
    } else {
      this.browserKey = null;
    }
    this.registrations.clear();
  }

  private async cancel(requestId: string, accessToken: string): Promise<void> {
    await this.sendJson(
      `/api/relay/jobs?requestId=${encodeURIComponent(requestId)}`,
      accessToken,
      { method: "DELETE", signal: AbortSignal.timeout(5_000) },
    );
  }
}

function serializeSystemRequest(
  path: string,
  systemAccessToken: string | null,
  init: RequestInit,
): Record<string, unknown> {
  if (
    !path.startsWith("/") ||
    path.startsWith("//") ||
    path.includes("\\") ||
    path.split(/[/?#]/u).includes("..") ||
    path.length > 2_048
  ) {
    throw new Error("System relay path is invalid");
  }
  const method = (init.method ?? "GET").toUpperCase();
  if (!["GET", "POST", "PUT", "PATCH", "DELETE"].includes(method)) {
    throw new Error("System relay method is not supported");
  }
  const headers = new Headers(init.headers);
  const safeHeaders: Record<string, string> = {};
  const idempotencyKey = headers.get("Idempotency-Key");
  const lastEventId = headers.get("Last-Event-ID");
  if (idempotencyKey) safeHeaders["Idempotency-Key"] = idempotencyKey;
  if (lastEventId) safeHeaders["Last-Event-ID"] = lastEventId;
  let body: string | null = null;
  if (typeof init.body === "string") {
    body = init.body;
    if (new TextEncoder().encode(body).byteLength > MAX_SYSTEM_REQUEST_BYTES) {
      throw new Error("System relay request is too large");
    }
    try {
      JSON.parse(body);
    } catch {
      throw new Error(
        "System relay currently accepts JSON request bodies only",
      );
    }
  } else if (init.body !== undefined && init.body !== null) {
    throw new Error("System relay currently accepts JSON request bodies only");
  }
  return {
    version: 1,
    method,
    path,
    authorization: systemAccessToken,
    headers: safeHeaders,
    body,
  };
}

function isSystemResponseEnvelope(
  value: unknown,
  maxBodyBytes = MAX_SYSTEM_RESPONSE_BYTES,
): value is SystemResponseEnvelope {
  return (
    isRecord(value) &&
    value["version"] === 1 &&
    Number.isInteger(value["status"]) &&
    Number(value["status"]) >= 200 &&
    Number(value["status"]) <= 599 &&
    typeof value["contentType"] === "string" &&
    value["contentType"].length <= 128 &&
    typeof value["body"] === "string" &&
    new TextEncoder().encode(value["body"]).byteLength <= maxBodyBytes
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function relayError(value: unknown, fallback: string): string {
  if (
    isRecord(value) &&
    isRecord(value["error"]) &&
    typeof value["error"]["code"] === "string"
  ) {
    return value["error"]["code"];
  }
  return fallback;
}

function delay(milliseconds: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(abortError());
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", cancel);
      resolve();
    }, milliseconds);
    const cancel = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      reject(abortError());
    };
    signal?.addEventListener("abort", cancel, { once: true });
  });
}

function abortError(): DOMException {
  return new DOMException("Relay request was cancelled", "AbortError");
}

class RelayTransportTimeoutError extends Error {
  constructor(timeoutMs = RELAY_HTTP_TIMEOUT_MS) {
    super(`Relay ติดต่อไม่สำเร็จภายใน ${timeoutMs / 1000} วินาที โปรดลองใหม่`);
    this.name = "RelayTransportTimeoutError";
  }
}

function waitWithSignal<T>(
  operation: Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const cancel = () => reject(signal.reason);
    signal.addEventListener("abort", cancel, { once: true });
    if (signal.aborted) cancel();
    void operation.then(
      (value) => {
        signal.removeEventListener("abort", cancel);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", cancel);
        reject(error);
      },
    );
  });
}
