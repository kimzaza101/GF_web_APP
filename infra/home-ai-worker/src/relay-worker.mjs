import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

import {
  openRelayJson,
  openRelayPayload,
  RELAY_AUDIO_RESPONSE_CIPHERTEXT_CHARS,
  sealRelayPayload,
} from "../../../apps/client/src/app/core/relay-crypto.mjs";
import {
  dispatchSystemRelayRequest,
  RelayDispatchError,
} from "./relay-protocol.mjs";
import { createRelayOutcomeLogger } from "./relay-outcome-log.mjs";
import { isLargeRelayResponseRead } from "../../../apps/client/src/app/core/relay-response-policy.mjs";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const KEY_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/u;
const MAX_JOB_TTL_MS = 10 * 60 * 1000;
const MAX_LEASE_SECONDS = 180;
const LEASE_RENEW_INTERVAL_MS = 40_000;
const IDLE_POLL_INTERVAL_MS = 750;
const ACTIVE_RUN_HOT_POLL_INTERVAL_MS = 75;
const ACTIVE_RUN_HOT_WINDOW_MS = 15_000;

export async function validateRelayWorkerConfig(config) {
  if (
    !isRecord(config) ||
    config.version !== 1 ||
    typeof config.supabaseUrl !== "string" ||
    typeof config.supabasePublishableKey !== "string" ||
    typeof config.workerEmail !== "string" ||
    typeof config.workerPassword !== "string" ||
    typeof config.systemBaseUrl !== "string" ||
    typeof config.relayPcDeviceId !== "string" ||
    !UUID_PATTERN.test(config.relayPcDeviceId) ||
    typeof config.relayPcKeyId !== "string" ||
    !KEY_ID_PATTERN.test(config.relayPcKeyId) ||
    typeof config.relayPcPublicKey !== "string" ||
    !/^[A-Za-z0-9_-]{43}$/u.test(config.relayPcPublicKey) ||
    typeof config.relayPcPrivateKey !== "string" ||
    !/^[A-Za-z0-9_-]{43}$/u.test(config.relayPcPrivateKey)
  ) {
    throw new TypeError("Protected AI relay worker configuration is invalid.");
  }

  let supabaseUrl;
  try {
    supabaseUrl = new URL(config.supabaseUrl);
  } catch {
    throw new TypeError(
      "Supabase URL in protected worker configuration is invalid.",
    );
  }
  if (
    supabaseUrl.protocol !== "https:" ||
    supabaseUrl.username ||
    supabaseUrl.password ||
    supabaseUrl.search ||
    supabaseUrl.hash
  ) {
    throw new TypeError("Relay worker requires the hosted Supabase HTTPS URL.");
  }
  if (!/^[^\s@]{1,128}@[^\s@]{1,255}$/u.test(config.workerEmail)) {
    throw new TypeError("Worker login email is invalid.");
  }
  if (
    config.workerPassword.length < 12 ||
    config.workerPassword.length > 1024 ||
    /[\r\n\0]/u.test(config.workerPassword)
  ) {
    throw new TypeError("Worker login password is invalid.");
  }
  validateLoopbackUrl(config.systemBaseUrl);
  const checkContext = {
    schema: 1,
    request_id: "00000000-0000-4000-8000-000000000099",
    owner_id: "00000000-0000-4000-8000-000000000098",
    direction: "phone-to-pc-request",
    expires_at: new Date(Date.now() + 60_000).toISOString(),
    recipient_device_id: config.relayPcDeviceId,
    recipient_key_id: config.relayPcKeyId,
  };
  let keyPairMatches = false;
  try {
    const keyCheckEnvelope = await sealRelayPayload(
      config.relayPcPublicKey,
      checkContext,
      "worker-key-check",
    );
    const keyCheckPayload = await openRelayPayload(
      config.relayPcPrivateKey,
      keyCheckEnvelope,
      checkContext,
    );
    keyPairMatches =
      new TextDecoder().decode(keyCheckPayload) === "worker-key-check";
  } catch {
    keyPairMatches = false;
  }
  if (!keyPairMatches) {
    throw new TypeError("Protected HPKE private/public keys do not match.");
  }
  return Object.freeze({ ...config, supabaseUrl: supabaseUrl.origin });
}

export async function executeRelayJob(job, config, dependencies) {
  const checked = validateJob(job, config);
  const requestContext = relayContext(checked, config, "phone-to-pc-request");
  const leaseController = new AbortController();
  const signal = combineSignals(
    leaseController.signal,
    AbortSignal.timeout(Math.max(1, checked.expiresAtMs - Date.now())),
  );
  let renewTimer;
  if (dependencies.renewJob) {
    renewTimer = setInterval(() => {
      void dependencies
        .renewJob(checked.requestId, checked.leaseToken, MAX_LEASE_SECONDS)
        .then((active) => {
          if (active !== true) leaseController.abort();
        })
        .catch(() => leaseController.abort());
    }, LEASE_RENEW_INTERVAL_MS);
    renewTimer.unref?.();
  }

  try {
    let request;
    try {
      request = await openRelayJson(
        config.relayPcPrivateKey,
        checked.envelope,
        requestContext,
      );
    } catch {
      return await completeFailure(
        checked,
        dependencies.completeJob,
        "hpke_decrypt_failed",
      );
    }

    if (isActiveRunRequest(request)) {
      dependencies.onActiveRunRequest?.();
    }

    let systemResponse;
    try {
      systemResponse = await dependencies.dispatch(request, signal);
    } catch (error) {
      const errorCode =
        error instanceof RelayDispatchError &&
        [
          "system_timeout",
          "system_unavailable",
          "system_rejected",
          "worker_rejected",
        ].includes(error.code)
          ? error.code
          : "worker_rejected";
      return await completeFailure(
        checked,
        dependencies.completeJob,
        errorCode,
      );
    }

    const responseContext = relayContext(
      checked,
      config,
      "pc-to-phone-result",
      checked.deviceId,
      checked.clientKeyId,
    );
    const isAudioChunkRead = isLargeRelayResponseRead(
      request.method,
      request.path,
    );
    let responseEnvelope;
    try {
      responseEnvelope = await sealRelayPayload(
        checked.clientPublicKey,
        responseContext,
        JSON.stringify(systemResponse),
        isAudioChunkRead ? RELAY_AUDIO_RESPONSE_CIPHERTEXT_CHARS : undefined,
      );
    } catch {
      return await completeFailure(
        checked,
        dependencies.completeJob,
        "worker_rejected",
      );
    }
    const completion = await dependencies.completeJob({
      p_request_id: checked.requestId,
      p_lease_token: checked.leaseToken,
      p_status: "succeeded",
      p_response_envelope: responseEnvelope,
      p_error_code: null,
    });
    return {
      requestId: checked.requestId,
      status: "succeeded",
      systemHttpStatus: boundedSystemHttpStatus(systemResponse),
      ...boundedCancellationOutcome(request, systemResponse),
      completion,
    };
  } finally {
    if (renewTimer) clearInterval(renewTimer);
  }
}

export function validateJob(job, config, now = Date.now()) {
  if (
    !isRecord(job) ||
    typeof job.request_id !== "string" ||
    !UUID_PATTERN.test(job.request_id) ||
    typeof job.owner_id !== "string" ||
    !UUID_PATTERN.test(job.owner_id) ||
    typeof job.device_id !== "string" ||
    !UUID_PATTERN.test(job.device_id) ||
    typeof job.client_key_id !== "string" ||
    !KEY_ID_PATTERN.test(job.client_key_id) ||
    typeof job.client_public_key !== "string" ||
    !/^[A-Za-z0-9_-]{43}$/u.test(job.client_public_key) ||
    job.pc_key_id !== config.relayPcKeyId ||
    typeof job.expires_at !== "string" ||
    typeof job.lease_token !== "string" ||
    !UUID_PATTERN.test(job.lease_token) ||
    !Number.isInteger(job.attempt_count) ||
    job.attempt_count < 1 ||
    job.attempt_count > 3 ||
    !isRelayEnvelope(job.request_envelope, config.relayPcKeyId)
  ) {
    throw new TypeError("Claimed AI relay job is invalid.");
  }
  const parsedExpiry = Date.parse(job.expires_at);
  if (
    !Number.isFinite(parsedExpiry) ||
    parsedExpiry <= now ||
    parsedExpiry > now + MAX_JOB_TTL_MS + 60_000
  ) {
    throw new TypeError("Claimed AI relay job has an invalid expiry.");
  }
  const contextExpiry = new Date(parsedExpiry).toISOString();
  if (!Number.isFinite(Date.parse(contextExpiry))) {
    throw new TypeError("Claimed AI relay job expiry cannot be normalized.");
  }
  return {
    requestId: job.request_id,
    ownerId: job.owner_id,
    deviceId: job.device_id,
    clientKeyId: job.client_key_id,
    clientPublicKey: job.client_public_key,
    pcKeyId: job.pc_key_id,
    expiresAt: contextExpiry,
    expiresAtMs: parsedExpiry,
    leaseToken: job.lease_token,
    envelope: job.request_envelope,
  };
}

export async function loadProtectedRelayWorkerConfig({
  projectRoot = findProjectRoot(),
  execFileSync = spawnSync,
} = {}) {
  if (process.platform !== "win32") {
    throw new Error(
      "DPAPI relay worker credentials can only be read on Windows.",
    );
  }
  const decryptor = path.join(
    projectRoot,
    "scripts",
    "protect-relay-worker-config.ps1",
  );
  const args = [
    "-NoProfile",
    "-NonInteractive",
    "-ExecutionPolicy",
    "Bypass",
    "-File",
    decryptor,
    "-Mode",
    "Read",
  ];
  const options = {
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 64 * 1024,
  };
  let result = execFileSync("pwsh.exe", args, options);
  if (result.error?.code === "ENOENT") {
    result = execFileSync("powershell.exe", args, options);
  }
  if (result.status !== 0) {
    throw new Error(
      "Could not decrypt the current-user relay worker settings.",
    );
  }
  return JSON.parse(result.stdout);
}

export class SupabaseRelayWorkerClient {
  constructor(config, { fetchImpl = fetch, now = () => Date.now() } = {}) {
    this.config = config;
    this.fetchImpl = fetchImpl;
    this.now = now;
    this.accessToken = null;
    this.refreshToken = null;
    this.accessExpiresAt = 0;
    this.signInInFlight = null;
  }

  async rpc(functionName, args) {
    if (
      !/^ai_relay_(?:claim_job|renew_job|complete_job)$/u.test(functionName)
    ) {
      throw new TypeError("Worker RPC is not allowlisted.");
    }
    const token = await this.getAccessToken();
    let response;
    try {
      response = await this.fetchImpl(
        new URL(`/rest/v1/rpc/${functionName}`, this.config.supabaseUrl),
        {
          method: "POST",
          headers: {
            apikey: this.config.supabasePublishableKey,
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
            "Accept-Profile": "public",
            "Content-Profile": "public",
          },
          body: JSON.stringify(args),
          signal: AbortSignal.timeout(10_000),
        },
      );
    } catch {
      throw new Error("Supabase relay worker RPC is unavailable.");
    }
    if (!response.ok) {
      if (response.status === 401) this.accessExpiresAt = 0;
      throw new Error(
        `Supabase relay worker RPC failed (HTTP ${response.status}).`,
      );
    }
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > 160 * 1024) {
      throw new Error("Supabase relay worker RPC response exceeded its limit.");
    }
    return text ? JSON.parse(text) : null;
  }

  async getAccessToken() {
    if (this.accessToken && this.now() < this.accessExpiresAt) {
      return this.accessToken;
    }
    this.signInInFlight ??= this.signIn();
    try {
      return await this.signInInFlight;
    } finally {
      this.signInInFlight = null;
    }
  }

  async signIn() {
    const response = await this.fetchImpl(
      new URL("/auth/v1/token?grant_type=password", this.config.supabaseUrl),
      {
        method: "POST",
        headers: {
          apikey: this.config.supabasePublishableKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email: this.config.workerEmail,
          password: this.config.workerPassword,
        }),
        signal: AbortSignal.timeout(10_000),
      },
    ).catch(() => null);
    if (!response?.ok) {
      throw new Error("Supabase relay worker sign-in failed.");
    }
    const value = await response.json().catch(() => null);
    if (
      !isRecord(value) ||
      typeof value.access_token !== "string" ||
      typeof value.refresh_token !== "string" ||
      !Number.isFinite(value.expires_in)
    ) {
      throw new Error("Supabase relay worker sign-in response is invalid.");
    }
    this.accessToken = value.access_token;
    this.refreshToken = value.refresh_token;
    this.accessExpiresAt =
      this.now() + Math.max(30, value.expires_in - 60) * 1000;
    return this.accessToken;
  }
}

export async function runRelayWorker(
  config,
  {
    client = new SupabaseRelayWorkerClient(config),
    dispatch = (request, signal) =>
      dispatchSystemRelayRequest(request, {
        systemBaseUrl: config.systemBaseUrl,
        signal,
      }),
    signal = new AbortController().signal,
    log = (event) => process.stdout.write(`${JSON.stringify(event)}\n`),
    wait = delay,
    now = Date.now,
    idlePollMs = IDLE_POLL_INTERVAL_MS,
    activeRunPollMs = ACTIVE_RUN_HOT_POLL_INTERVAL_MS,
    activeRunHotWindowMs = ACTIVE_RUN_HOT_WINDOW_MS,
  } = {},
) {
  const checkedConfig = await validateRelayWorkerConfig(config);
  let activeRunHotUntil = 0;
  while (!signal.aborted) {
    try {
      const job = await client.rpc("ai_relay_claim_job", {
        p_lease_seconds: MAX_LEASE_SECONDS,
      });
      if (job === null) {
        const activeRunRemainingMs = activeRunHotUntil - now();
        const pollInterval =
          activeRunRemainingMs > 0
            ? Math.min(activeRunPollMs, activeRunRemainingMs)
            : idlePollMs;
        await wait(pollInterval, signal);
        continue;
      }
      const jobId = isRecord(job) ? job.request_id : null;
      const result = await executeRelayJob(job, checkedConfig, {
        dispatch,
        onActiveRunRequest: () => {
          activeRunHotUntil = now() + activeRunHotWindowMs;
        },
        completeJob: (args) => client.rpc("ai_relay_complete_job", args),
        renewJob: async (requestId, leaseToken, leaseSeconds) =>
          client.rpc("ai_relay_renew_job", {
            p_request_id: requestId,
            p_lease_token: leaseToken,
            p_lease_seconds: leaseSeconds,
          }),
      });
      await log({
        event: "relay_job_finished",
        requestId: jobId,
        status: result.status,
        errorCode: result.errorCode ?? null,
        systemHttpStatus: result.systemHttpStatus ?? null,
        ...(result.systemOperation === "run_cancel"
          ? {
              systemOperation: "run_cancel",
              runFingerprint: result.runFingerprint,
              cancellationAcknowledged: result.cancellationAcknowledged,
            }
          : {}),
      });
    } catch (error) {
      await log({
        event: "relay_worker_error",
        code: error instanceof RelayDispatchError ? error.code : "worker_error",
      });
      await wait(2_000, signal).catch(() => undefined);
    }
  }
}

function isActiveRunRequest(request) {
  if (!isRecord(request) || typeof request.path !== "string") return false;
  const method = typeof request.method === "string" ? request.method : "";
  return (
    (method === "POST" &&
      /^\/conversations\/[0-9a-f-]{36}\/messages(?:\?|$)/iu.test(
        request.path,
      )) ||
    (method === "GET" &&
      /^\/runs\/[0-9a-f-]{36}\/events\/batch(?:\?|$)/iu.test(request.path))
  );
}

function relayContext(
  job,
  config,
  direction,
  recipientDeviceId = config.relayPcDeviceId,
  recipientKeyId = config.relayPcKeyId,
) {
  return {
    schema: 1,
    request_id: job.requestId,
    owner_id: job.ownerId,
    direction,
    expires_at: job.expiresAt,
    recipient_device_id: recipientDeviceId,
    recipient_key_id: recipientKeyId,
  };
}

async function completeFailure(job, completeJob, errorCode) {
  const completion = await completeJob({
    p_request_id: job.requestId,
    p_lease_token: job.leaseToken,
    p_status: "failed",
    p_response_envelope: null,
    p_error_code: errorCode,
  });
  return { requestId: job.requestId, status: "failed", errorCode, completion };
}

function boundedSystemHttpStatus(response) {
  return isRecord(response) &&
    Number.isInteger(response.status) &&
    response.status >= 100 &&
    response.status <= 599
    ? response.status
    : null;
}

function boundedCancellationOutcome(request, response) {
  if (!isRecord(request) || request.method !== "POST") return {};
  const match = /^\/runs\/([^/]+)\/cancel$/u.exec(request.path);
  if (!match || !UUID_PATTERN.test(match[1])) return {};
  const outcome = {
    systemOperation: "run_cancel",
    runFingerprint: createHash("sha256").update(match[1]).digest("hex"),
    cancellationAcknowledged: null,
  };
  const status = boundedSystemHttpStatus(response);
  if (
    status === null ||
    status < 200 ||
    status >= 300 ||
    typeof response.contentType !== "string" ||
    !/^application\/json(?:\s*;|$)/iu.test(response.contentType) ||
    typeof response.body !== "string" ||
    response.body.length > 1024
  ) {
    return outcome;
  }
  try {
    const value = JSON.parse(response.body);
    if (
      isRecord(value) &&
      Object.keys(value).length === 1 &&
      Object.hasOwn(value, "cancelled") &&
      typeof value.cancelled === "boolean"
    ) {
      outcome.cancellationAcknowledged = value.cancelled;
    }
  } catch {
    // Invalid cancellation responses remain unverified in local diagnostics.
  }
  return outcome;
}

function isRelayEnvelope(value, expectedKeyId) {
  return (
    isRecord(value) &&
    Object.keys(value).length === 5 &&
    value.version === 1 &&
    isRecord(value.suite) &&
    value.suite.kem === "DHKEM(X25519,HKDF-SHA256)" &&
    value.suite.kdf === "HKDF-SHA256" &&
    value.suite.aead === "AES-256-GCM" &&
    value.suite.mode === "base" &&
    value.recipient_key_id === expectedKeyId &&
    typeof value.enc === "string" &&
    /^[A-Za-z0-9_-]{1,256}$/u.test(value.enc) &&
    typeof value.ciphertext === "string" &&
    /^[A-Za-z0-9_-]{1,122880}$/u.test(value.ciphertext)
  );
}

function validateLoopbackUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new TypeError("SYSTEM_BASE_URL is invalid.");
  }
  if (
    url.protocol !== "http:" ||
    !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new TypeError("SYSTEM_BASE_URL must remain on loopback.");
  }
}

function combineSignals(...signals) {
  return AbortSignal.any(signals.filter(Boolean));
}

function delay(milliseconds, signal) {
  if (signal.aborted) return Promise.reject(new Error("Worker stopping."));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve();
    }, milliseconds);
    const stop = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      reject(new Error("Worker stopping."));
    };
    signal.addEventListener("abort", stop, { once: true });
  });
}

function findProjectRoot() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

async function main() {
  const config = await loadProtectedRelayWorkerConfig();
  const validated = await validateRelayWorkerConfig(config);
  const controller = new AbortController();
  process.once("SIGINT", () => controller.abort());
  process.once("SIGTERM", () => controller.abort());
  await runRelayWorker(validated, {
    signal: controller.signal,
    log: createRelayOutcomeLogger({
      directory: path.resolve(findProjectRoot(), ".cache", "relay-outcomes"),
    }),
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await main().catch(() => {
    process.stderr.write(
      "AI relay worker stopped during startup. Check its local protected configuration.\n",
    );
    process.exitCode = 1;
  });
}
