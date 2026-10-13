import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const READ_RPC = "ai_queue_worker_read_job";
const PUBLISH_RPC = "ai_queue_worker_publish_result";
const ACK_RPC = "ai_queue_worker_ack_job";
const REQUEST_PATH = "/v1/assistant/chat";
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_RESULT_BYTES = 65_536;

function integer(value, name, min, max, fallback) {
  const parsed = value === undefined || value === "" ? fallback : Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new Error("invalid_" + name);
  }
  return parsed;
}

function isLoopback(hostname) {
  return (
    hostname === "127.0.0.1" || hostname === "localhost" || hostname === "[::1]"
  );
}

export function loadConfig(env = process.env) {
  const supabaseUrl = new URL(env.SUPABASE_URL || "");
  if (
    supabaseUrl.protocol !== "https:" &&
    !(supabaseUrl.protocol === "http:" && isLoopback(supabaseUrl.hostname))
  ) {
    throw new Error("supabase_url_must_use_https");
  }
  if (
    supabaseUrl.username ||
    supabaseUrl.password ||
    supabaseUrl.search ||
    supabaseUrl.hash
  ) {
    throw new Error("invalid_supabase_url");
  }
  supabaseUrl.pathname = supabaseUrl.pathname.replace(/\/+$/, "");

  const gatewayUrl = new URL(env.GATEWAY_URL || "http://127.0.0.1:3002");
  if (
    gatewayUrl.protocol !== "http:" ||
    !isLoopback(gatewayUrl.hostname) ||
    gatewayUrl.port !== "3002" ||
    gatewayUrl.username ||
    gatewayUrl.password ||
    gatewayUrl.search ||
    gatewayUrl.hash ||
    (gatewayUrl.pathname !== "/" && gatewayUrl.pathname !== "")
  ) {
    throw new Error("gateway_must_be_loopback_127_0_0_1_3002");
  }
  gatewayUrl.pathname = "";

  const gatewayTimeoutMs = integer(
    env.GATEWAY_TIMEOUT_MS,
    "gateway_timeout",
    1_000,
    120_000,
    90_000,
  );
  const queueVisibilitySeconds = integer(
    env.QUEUE_VISIBILITY_SECONDS,
    "queue_visibility",
    30,
    600,
    180,
  );
  if (queueVisibilitySeconds * 1_000 <= gatewayTimeoutMs + 5_000) {
    throw new Error("queue_visibility_must_exceed_gateway_timeout");
  }

  const workerEmail = (env.SUPABASE_WORKER_EMAIL || "").trim();
  const workerPassword = env.SUPABASE_WORKER_PASSWORD || "";
  const publishableKey = env.SUPABASE_PUBLISHABLE_KEY || "";
  const gatewayToken = env.GATEWAY_TOKEN || "";
  if (!workerEmail || !workerPassword || !publishableKey || !gatewayToken) {
    throw new Error("missing_worker_configuration");
  }

  return {
    supabaseUrl,
    publishableKey,
    workerEmail,
    workerPassword,
    gatewayUrl,
    gatewayToken,
    gatewayTimeoutMs,
    queueVisibilitySeconds,
    pollIntervalMs: integer(
      env.POLL_INTERVAL_MS,
      "poll_interval",
      250,
      30_000,
      2_000,
    ),
    maxAttempts: integer(env.MAX_ATTEMPTS, "max_attempts", 1, 10, 3),
  };
}

function decodeJwtClaims(token) {
  try {
    const segment = token.split(".")[1];
    if (!segment) return null;
    return JSON.parse(Buffer.from(segment, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

export class SupabaseQueueClient {
  constructor(config, fetchImpl = fetch, now = () => Date.now()) {
    this.config = config;
    this.fetch = fetchImpl;
    this.now = now;
    this.session = null;
  }

  async #authRequest(grant, payload) {
    const endpoint = new URL(
      "/auth/v1/token?grant_type=" + grant,
      this.config.supabaseUrl,
    );
    let response;
    try {
      response = await this.fetch(endpoint, {
        method: "POST",
        headers: {
          apikey: this.config.publishableKey,
          "content-type": "application/json",
        },
        body: JSON.stringify(payload),
      });
    } catch {
      throw new Error("supabase_auth_unavailable");
    }
    if (!response.ok) throw new Error("supabase_auth_failed");
    let session;
    try {
      session = await response.json();
    } catch {
      throw new Error("supabase_auth_invalid_response");
    }
    if (!session.access_token || !session.refresh_token)
      throw new Error("supabase_auth_invalid_response");
    const claims = decodeJwtClaims(session.access_token);
    if (claims?.app_metadata?.ai_queue_worker !== true) {
      throw new Error("supabase_identity_is_not_queue_worker");
    }
    const expiresIn = Number(session.expires_in);
    this.session = {
      accessToken: session.access_token,
      refreshToken: session.refresh_token,
      expiresAt: Number.isFinite(Number(session.expires_at))
        ? Number(session.expires_at) * 1_000
        : this.now() + (Number.isFinite(expiresIn) ? expiresIn : 3_600) * 1_000,
    };
  }

  async #ensureSession(forceRefresh = false) {
    if (!this.session) {
      await this.#authRequest("password", {
        email: this.config.workerEmail,
        password: this.config.workerPassword,
      });
      return;
    }
    if (forceRefresh || this.session.expiresAt - this.now() <= 60_000) {
      try {
        await this.#authRequest("refresh_token", {
          refresh_token: this.session.refreshToken,
        });
      } catch (error) {
        if (error.message === "supabase_identity_is_not_queue_worker")
          throw error;
        await this.#authRequest("password", {
          email: this.config.workerEmail,
          password: this.config.workerPassword,
        });
      }
    }
  }

  async #rpc(functionName, payload) {
    await this.#ensureSession();
    const endpoint = new URL(
      "/rest/v1/rpc/" + functionName,
      this.config.supabaseUrl,
    );
    const makeRequest = () =>
      this.fetch(endpoint, {
        method: "POST",
        headers: {
          apikey: this.config.publishableKey,
          authorization: "Bearer " + this.session.accessToken,
          "content-type": "application/json",
          "accept-profile": "public",
          "content-profile": "public",
        },
        body: JSON.stringify(payload),
      });

    let response;
    try {
      response = await makeRequest();
      if (response.status === 401) {
        await this.#ensureSession(true);
        response = await makeRequest();
      }
    } catch (error) {
      if (error.message.startsWith("supabase_")) throw error;
      throw new Error("supabase_queue_unavailable");
    }
    if (!response.ok) throw new Error("supabase_queue_request_failed");
    try {
      return await response.json();
    } catch {
      throw new Error("supabase_queue_invalid_response");
    }
  }

  async readJob() {
    const rows = await this.#rpc(READ_RPC, {
      p_visibility_seconds: this.config.queueVisibilitySeconds,
    });
    if (!Array.isArray(rows))
      throw new Error("supabase_queue_invalid_response");
    return rows;
  }

  async publishResult(message) {
    return this.#rpc(PUBLISH_RPC, { p_message: message });
  }

  async ackJob(messageId) {
    return this.#rpc(ACK_RPC, { p_message_id: messageId });
  }
}

function requestIdOf(job) {
  const message = job?.message;
  return message &&
    typeof message.request_id === "string" &&
    UUID_RE.test(message.request_id)
    ? message.request_id
    : null;
}

function safeErrorCode(status) {
  if (status === 429) return "gateway_busy";
  if (status === 408 || status === 502 || status === 503 || status === 504)
    return "gateway_unavailable";
  return "gateway_rejected";
}

async function gatewayRequest(config, job, fetchImpl) {
  const endpoint = new URL(REQUEST_PATH, config.gatewayUrl);
  let response;
  try {
    response = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        authorization: "Bearer " + config.gatewayToken,
        "content-type": "application/json",
      },
      body: JSON.stringify(job.message.gateway_request),
      signal: AbortSignal.timeout(config.gatewayTimeoutMs),
    });
  } catch {
    return { kind: "retryable", errorCode: "gateway_unavailable" };
  }

  if (!response.ok) {
    const retryable =
      response.status === 408 ||
      response.status === 429 ||
      response.status === 502 ||
      response.status === 503 ||
      response.status === 504;
    return {
      kind: retryable ? "retryable" : "failed",
      errorCode: safeErrorCode(response.status),
    };
  }

  let raw;
  try {
    raw = await response.text();
  } catch {
    return { kind: "retryable", errorCode: "gateway_unavailable" };
  }
  if (Buffer.byteLength(raw, "utf8") > MAX_RESULT_BYTES) {
    return { kind: "failed", errorCode: "gateway_result_too_large" };
  }

  try {
    return { kind: "succeeded", response: JSON.parse(raw) };
  } catch {
    return { kind: "failed", errorCode: "gateway_invalid_response" };
  }
}

export async function processQueuedJob(
  job,
  { config, queue, fetchImpl = fetch, logger = console },
) {
  const requestId = requestIdOf(job);
  const messageId = job?.msg_id;
  if (!messageId || !/^\d+$/.test(String(messageId))) {
    logger.error("queue_message_invalid_id");
    return "invalid";
  }
  if (
    !requestId ||
    job.message.version !== 1 ||
    !job.message.gateway_request ||
    typeof job.message.gateway_request !== "object" ||
    Array.isArray(job.message.gateway_request)
  ) {
    await queue.ackJob(messageId);
    logger.warn("queue_message_rejected", { message_id: String(messageId) });
    return "rejected";
  }

  const result = await gatewayRequest(config, job, fetchImpl);
  if (result.kind === "retryable" && Number(job.read_ct) < config.maxAttempts) {
    logger.info("queue_job_retry", {
      request_id: requestId,
      read_count: Number(job.read_ct),
    });
    return "retry";
  }

  const responseMessage =
    result.kind === "succeeded"
      ? {
          version: 1,
          request_id: requestId,
          status: "succeeded",
          response: result.response,
        }
      : {
          version: 1,
          request_id: requestId,
          status: "failed",
          error_code:
            result.kind === "retryable" ? "retry_exhausted" : result.errorCode,
        };

  const encodedResult = JSON.stringify(responseMessage);
  if (Buffer.byteLength(encodedResult, "utf8") > MAX_RESULT_BYTES) {
    responseMessage.status = "failed";
    delete responseMessage.response;
    responseMessage.error_code = "gateway_result_too_large";
  }

  await queue.publishResult(responseMessage);
  await queue.ackJob(messageId);
  logger.info("queue_job_completed", {
    request_id: requestId,
    status: responseMessage.status,
  });
  return responseMessage.status;
}

function delay(ms, signal) {
  if (signal?.aborted) return Promise.resolve();
  return new Promise((resolvePromise) => {
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolvePromise();
    }
    signal?.addEventListener("abort", done, { once: true });
  });
}

export async function runWorker({
  config,
  queue,
  fetchImpl = fetch,
  logger = console,
  signal,
}) {
  while (!signal?.aborted) {
    let jobs;
    try {
      jobs = await queue.readJob();
    } catch {
      logger.warn("queue_poll_failed");
      await delay(config.pollIntervalMs, signal);
      continue;
    }
    if (jobs.length === 0) {
      await delay(config.pollIntervalMs, signal);
      continue;
    }
    for (const job of jobs) {
      if (signal?.aborted) break;
      try {
        await processQueuedJob(job, { config, queue, fetchImpl, logger });
      } catch {
        logger.error("queue_job_processing_failed", {
          message_id: /^\d+$/.test(String(job?.msg_id))
            ? String(job.msg_id)
            : "unknown",
        });
      }
    }
  }
}

async function main() {
  const config = loadConfig();
  const queue = new SupabaseQueueClient(config);
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  console.info("home_ai_queue_worker_started");
  await runWorker({ config, queue, signal: controller.signal });
  console.info("home_ai_queue_worker_stopped");
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  main().catch(() => {
    console.error("home_ai_queue_worker_start_failed");
    process.exitCode = 1;
  });
}
