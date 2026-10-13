import test from "node:test";
import assert from "node:assert/strict";
import {
  loadConfig,
  processQueuedJob,
  SupabaseQueueClient,
} from "../src/worker.mjs";

const requestId = "7ee1f2c6-b9fc-4bf6-9a62-77a9a68b1a01";
const job = (readCount = 1) => ({
  msg_id: "12",
  read_ct: readCount,
  message: {
    version: 1,
    request_id: requestId,
    gateway_request: { message: "hello" },
  },
});

function config(overrides = {}) {
  return {
    supabaseUrl: new URL("https://example.supabase.co"),
    publishableKey: "public-key",
    workerEmail: "worker@example.test",
    workerPassword: "test-password",
    gatewayUrl: new URL("http://127.0.0.1:3002"),
    gatewayToken: "gateway-secret",
    gatewayTimeoutMs: 90_000,
    queueVisibilitySeconds: 180,
    pollIntervalMs: 2_000,
    maxAttempts: 3,
    ...overrides,
  };
}

function jwt(claims) {
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return "header." + payload + ".signature";
}

test("worker config requires HTTPS Supabase and fixed loopback gateway", () => {
  const env = {
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "public-key",
    SUPABASE_WORKER_EMAIL: "worker@example.test",
    SUPABASE_WORKER_PASSWORD: "password",
    GATEWAY_TOKEN: "token",
  };
  assert.equal(loadConfig(env).gatewayUrl.href, "http://127.0.0.1:3002/");
  assert.throws(
    () => loadConfig({ ...env, GATEWAY_URL: "http://192.168.1.50:3002" }),
    /gateway_must_be_loopback/,
  );
  assert.throws(
    () => loadConfig({ ...env, SUPABASE_URL: "http://example.supabase.co" }),
    /supabase_url_must_use_https/,
  );
});

test("worker authenticates as a queue-only app_metadata identity before RPC", async () => {
  const calls = [];
  const token = jwt({
    app_metadata: { ai_queue_worker: true },
    exp: Math.floor(Date.now() / 1_000) + 3_600,
  });
  const queue = new SupabaseQueueClient(config(), async (url, options) => {
    calls.push({ url: String(url), options });
    if (String(url).includes("/auth/v1/token?grant_type=password")) {
      return Response.json({
        access_token: token,
        refresh_token: "refresh",
        expires_in: 3_600,
      });
    }
    if (String(url).includes("/rest/v1/rpc/ai_queue_worker_read_job")) {
      return Response.json([]);
    }
    throw new Error("unexpected_fetch");
  });

  assert.deepEqual(await queue.readJob(), []);
  const rpc = calls.find((call) => call.url.includes("/rest/v1/rpc/"));
  assert.equal(rpc.options.headers.apikey, "public-key");
  assert.equal(rpc.options.headers.authorization, "Bearer " + token);
  assert.deepEqual(JSON.parse(rpc.options.body), { p_visibility_seconds: 180 });
});

test("worker refuses an Auth identity without the protected app_metadata claim", async () => {
  const token = jwt({
    app_metadata: {},
    exp: Math.floor(Date.now() / 1_000) + 3_600,
  });
  const queue = new SupabaseQueueClient(config(), async () =>
    Response.json({
      access_token: token,
      refresh_token: "refresh",
      expires_in: 3_600,
    }),
  );
  await assert.rejects(
    queue.readJob(),
    /supabase_identity_is_not_queue_worker/,
  );
});

test("successful gateway result is published before the request is acknowledged", async () => {
  const order = [];
  const queue = {
    async publishResult(message) {
      order.push(["publish", message]);
    },
    async ackJob(messageId) {
      order.push(["ack", messageId]);
      return true;
    },
  };
  const fetchImpl = async (url, options) => {
    assert.equal(String(url), "http://127.0.0.1:3002/v1/assistant/chat");
    assert.equal(options.headers.authorization, "Bearer gateway-secret");
    assert.deepEqual(JSON.parse(options.body), { message: "hello" });
    return Response.json({ assistant: { text: "hi" } });
  };
  const result = await processQueuedJob(job(), {
    config: config(),
    queue,
    fetchImpl,
    logger: { info() {}, warn() {}, error() {} },
  });

  assert.equal(result, "succeeded");
  assert.equal(order[0][0], "publish");
  assert.equal(order[0][1].request_id, requestId);
  assert.equal(order[0][1].status, "succeeded");
  assert.deepEqual(order[0][1].response, { assistant: { text: "hi" } });
  assert.deepEqual(order[1], ["ack", "12"]);
});

test("transient gateway failure leaves a job visible for retry, then reports sanitized failure", async () => {
  let published;
  let acked = false;
  const queue = {
    async publishResult(message) {
      published = message;
    },
    async ackJob() {
      acked = true;
    },
  };
  const fetchImpl = async () =>
    Response.json({ error: { message: "private detail" } }, { status: 503 });
  const logger = { info() {}, warn() {}, error() {} };

  assert.equal(
    await processQueuedJob(job(1), {
      config: config(),
      queue,
      fetchImpl,
      logger,
    }),
    "retry",
  );
  assert.equal(acked, false);
  assert.equal(published, undefined);

  assert.equal(
    await processQueuedJob(job(3), {
      config: config(),
      queue,
      fetchImpl,
      logger,
    }),
    "failed",
  );
  assert.equal(published.error_code, "retry_exhausted");
  assert.equal(published.status, "failed");
  assert.equal(JSON.stringify(published).includes("private detail"), false);
  assert.equal(acked, true);
});

test("malformed job is discarded without contacting the gateway", async () => {
  let acked = false;
  const queue = {
    async publishResult() {
      throw new Error("unexpected_publish");
    },
    async ackJob() {
      acked = true;
    },
  };
  const fetchImpl = async () => {
    throw new Error("unexpected_gateway_request");
  };
  const malformed = {
    ...job(),
    message: { version: 1, request_id: "bad", gateway_request: {} },
  };
  const logger = { info() {}, warn() {}, error() {} };

  assert.equal(
    await processQueuedJob(malformed, {
      config: config(),
      queue,
      fetchImpl,
      logger,
    }),
    "rejected",
  );
  assert.equal(acked, true);
});
