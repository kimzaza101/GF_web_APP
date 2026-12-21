import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";

import {
  generateRelayKeyPair,
  openRelayJson,
  RELAY_AUDIO_RESPONSE_CIPHERTEXT_CHARS,
  sealRelayPayload,
} from "../../../apps/client/src/app/core/relay-crypto.mjs";
import {
  executeRelayJob,
  runRelayWorker,
  SupabaseRelayWorkerClient,
  validateRelayWorkerConfig,
} from "../src/relay-worker.mjs";
import { RelayDispatchError } from "../src/relay-protocol.mjs";

const ownerId = "00000000-0000-4000-8000-000000000001";
const clientDeviceId = "00000000-0000-4000-8000-000000000002";
const pcDeviceId = "00000000-0000-4000-8000-000000000003";
const requestId = "00000000-0000-4000-8000-000000000004";
const leaseToken = "00000000-0000-4000-8000-000000000005";
const clientKeyId = "client-key-01";
const pcKeyId = "pc-key-01";
const expiresAt = new Date(Date.now() + 120_000).toISOString();

async function fixture() {
  const pcKeys = await generateRelayKeyPair();
  const clientKeys = await generateRelayKeyPair();
  const config = {
    version: 1,
    supabaseUrl: "https://project.supabase.co",
    supabasePublishableKey: "sb_publishable_test-key",
    workerEmail: "relay-worker@example.invalid",
    workerPassword: "synthetic-worker-password",
    systemBaseUrl: "http://127.0.0.1:3000",
    relayPcDeviceId: pcDeviceId,
    relayPcKeyId: pcKeyId,
    relayPcPublicKey: pcKeys.publicKey,
    relayPcPrivateKey: pcKeys.privateKey,
  };
  const requestContext = {
    schema: 1,
    request_id: requestId,
    owner_id: ownerId,
    direction: "phone-to-pc-request",
    expires_at: expiresAt,
    recipient_device_id: pcDeviceId,
    recipient_key_id: pcKeyId,
  };
  const requestEnvelope = await sealRelayPayload(
    pcKeys.publicKey,
    requestContext,
    JSON.stringify({
      version: 1,
      method: "GET",
      path: "/conversations",
      authorization: `eyJ${"a".repeat(52)}`,
      headers: {},
      body: null,
    }),
  );
  const job = {
    request_id: requestId,
    owner_id: ownerId,
    device_id: clientDeviceId,
    client_key_id: clientKeyId,
    client_public_key: clientKeys.publicKey,
    pc_key_id: pcKeyId,
    expires_at: expiresAt,
    attempt_count: 1,
    lease_token: leaseToken,
    request_envelope: requestEnvelope,
  };
  return { config, pcKeys, clientKeys, job };
}

async function setSystemRequest(value, request) {
  value.job.request_envelope = await sealRelayPayload(
    value.config.relayPcPublicKey,
    {
      schema: 1,
      request_id: requestId,
      owner_id: ownerId,
      direction: "phone-to-pc-request",
      expires_at: expiresAt,
      recipient_device_id: pcDeviceId,
      recipient_key_id: pcKeyId,
    },
    JSON.stringify({
      version: 1,
      authorization: `eyJ${"a".repeat(52)}`,
      headers: {},
      body: null,
      ...request,
    }),
  );
}

test("validates protected worker configuration and matching loopback/key profile", async () => {
  const value = await fixture();
  const checked = await validateRelayWorkerConfig(value.config);
  assert.equal(checked.supabaseUrl, "https://project.supabase.co");
  await assert.rejects(
    validateRelayWorkerConfig({
      ...value.config,
      systemBaseUrl: "http://192.168.1.2:3000",
    }),
    /loopback/i,
  );
  await assert.rejects(
    validateRelayWorkerConfig({
      ...value.config,
      relayPcPublicKey: value.job.client_public_key,
    }),
    /keys do not match/i,
  );
});

test("active run request enables the bounded 75ms worker hot loop", async () => {
  const value = await fixture();
  await setSystemRequest(value, {
    method: "POST",
    path: "/conversations/00000000-0000-4000-8000-000000000006/messages",
  });
  const controller = new AbortController();
  const waits = [];
  let claimCount = 0;
  await runRelayWorker(value.config, {
    signal: controller.signal,
    dispatch: async () => ({
      version: 1,
      status: 200,
      contentType: "application/json",
      body: "{}",
    }),
    client: {
      async rpc(name) {
        if (name === "ai_relay_claim_job") {
          claimCount += 1;
          return claimCount === 1 ? value.job : null;
        }
        assert.equal(name, "ai_relay_complete_job");
        return { status: "succeeded" };
      },
    },
    log() {},
    wait: async (milliseconds) => {
      waits.push(milliseconds);
      controller.abort();
    },
  });

  assert.deepEqual(waits, [75]);
  assert.equal(claimCount, 2);
});

test("worker uses the normal idle interval when no active run request was seen", async () => {
  const value = await fixture();
  const controller = new AbortController();
  const waits = [];
  await runRelayWorker(value.config, {
    signal: controller.signal,
    client: {
      async rpc(name) {
        assert.equal(name, "ai_relay_claim_job");
        return null;
      },
    },
    log() {},
    wait: async (milliseconds) => {
      waits.push(milliseconds);
      controller.abort();
    },
  });

  assert.deepEqual(waits, [750]);
});

test("worker persists a completed outcome before claiming another relay job", async () => {
  const value = await fixture();
  const controller = new AbortController();
  let persisted = false;
  let claimCount = 0;
  await runRelayWorker(value.config, {
    signal: controller.signal,
    dispatch: async () => ({
      version: 1,
      status: 200,
      contentType: "application/json",
      body: "{}",
    }),
    client: {
      async rpc(name) {
        if (name === "ai_relay_claim_job") {
          claimCount += 1;
          if (claimCount === 1) return value.job;
          assert.equal(persisted, true);
          return null;
        }
        assert.equal(name, "ai_relay_complete_job");
        return { status: "succeeded" };
      },
    },
    log: async (event) => {
      assert.equal(event.event, "relay_job_finished");
      await Promise.resolve();
      persisted = true;
    },
    wait: async () => controller.abort(),
  });

  assert.equal(claimCount, 2);
});

test("decrypts only the loopback System request and returns an encrypted phone result", async () => {
  const value = await fixture();
  let dispatched;
  let completed;
  const result = await executeRelayJob(value.job, value.config, {
    dispatch: async (request) => {
      dispatched = request;
      return {
        version: 1,
        status: 200,
        contentType: "application/json; charset=utf-8",
        body: '[{"id":"synthetic"}]',
      };
    },
    completeJob: async (args) => {
      completed = args;
      return { status: "succeeded" };
    },
  });

  assert.equal(result.status, "succeeded");
  assert.equal(result.systemHttpStatus, 200);
  assert.equal(dispatched.path, "/conversations");
  assert.equal(dispatched.method, "GET");
  assert.equal(completed.p_request_id, requestId);
  assert.equal(completed.p_status, "succeeded");
  assert.equal(
    JSON.stringify(completed.p_response_envelope).includes("synthetic"),
    false,
  );
  const responseContext = {
    schema: 1,
    request_id: requestId,
    owner_id: ownerId,
    direction: "pc-to-phone-result",
    expires_at: expiresAt,
    recipient_device_id: clientDeviceId,
    recipient_key_id: clientKeyId,
  };
  assert.deepEqual(
    await openRelayJson(
      value.clientKeys.privateKey,
      completed.p_response_envelope,
      responseContext,
    ),
    {
      version: 1,
      status: 200,
      contentType: "application/json; charset=utf-8",
      body: '[{"id":"synthetic"}]',
    },
  );
});

test("seals the larger result only for an exact audio chunk read", async () => {
  const value = await fixture();
  const requestContext = {
    schema: 1,
    request_id: requestId,
    owner_id: ownerId,
    direction: "phone-to-pc-request",
    expires_at: expiresAt,
    recipient_device_id: pcDeviceId,
    recipient_key_id: pcKeyId,
  };
  value.job.request_envelope = await sealRelayPayload(
    value.config.relayPcPublicKey,
    requestContext,
    JSON.stringify({
      version: 1,
      method: "GET",
      path: "/audio/00000000-0000-4000-8000-000000000006/chunks/0",
      authorization: `eyJ${"a".repeat(52)}`,
      headers: {},
      body: null,
    }),
  );
  let completed;
  const responseBody = JSON.stringify({ audioBase64: "a".repeat(700 * 1024) });
  const result = await executeRelayJob(value.job, value.config, {
    dispatch: async () => ({
      version: 1,
      status: 200,
      contentType: "application/json",
      body: responseBody,
    }),
    completeJob: async (args) => {
      completed = args;
      return { status: args.p_status };
    },
  });
  assert.equal(result.status, "succeeded");
  assert.ok(
    completed.p_response_envelope.ciphertext.length <=
      RELAY_AUDIO_RESPONSE_CIPHERTEXT_CHARS,
  );
  const responseContext = {
    schema: 1,
    request_id: requestId,
    owner_id: ownerId,
    direction: "pc-to-phone-result",
    expires_at: expiresAt,
    recipient_device_id: clientDeviceId,
    recipient_key_id: clientKeyId,
  };
  const opened = await openRelayJson(
    value.clientKeys.privateKey,
    completed.p_response_envelope,
    responseContext,
    RELAY_AUDIO_RESPONSE_CIPHERTEXT_CHARS,
  );
  assert.equal(opened.body, responseBody);
});

test("rejects ciphertext tampering and reports only the bounded failure code", async () => {
  const value = await fixture();
  const tampered = {
    ...value.job,
    request_envelope: {
      ...value.job.request_envelope,
      ciphertext: `${value.job.request_envelope.ciphertext[0] === "A" ? "B" : "A"}${value.job.request_envelope.ciphertext.slice(1)}`,
    },
  };
  let completed;
  const result = await executeRelayJob(tampered, value.config, {
    dispatch: async () =>
      assert.fail("Invalid ciphertext must not reach System."),
    completeJob: async (args) => {
      completed = args;
      return {};
    },
  });
  assert.equal(result.errorCode, "hpke_decrypt_failed");
  assert.equal("systemHttpStatus" in result, false);
  assert.equal(completed.p_status, "failed");
  assert.equal(completed.p_error_code, "hpke_decrypt_failed");
  assert.equal("p_response_envelope" in completed, true);
  assert.equal(completed.p_response_envelope, null);
});

for (const cancelled of [true, false]) {
  test(`reports the exact System cancellation acknowledgement ${cancelled} without exposing its run ID`, async () => {
    const value = await fixture();
    const runId = "00000000-0000-4000-8000-000000000006";
    await setSystemRequest(value, {
      method: "POST",
      path: `/runs/${runId}/cancel`,
    });
    const response = {
      version: 1,
      status: 201,
      contentType: "application/json; charset=utf-8",
      body: JSON.stringify({ cancelled }),
    };
    let completed;
    const result = await executeRelayJob(value.job, value.config, {
      dispatch: async () => response,
      completeJob: async (args) => {
        completed = args;
        return { status: args.p_status };
      },
    });
    const runFingerprint = createHash("sha256").update(runId).digest("hex");
    assert.equal(result.systemOperation, "run_cancel");
    assert.equal(result.runFingerprint, runFingerprint);
    assert.equal(result.cancellationAcknowledged, cancelled);
    assert.equal(JSON.stringify(result).includes(runId), false);
    assert.deepEqual(
      await openRelayJson(
        value.clientKeys.privateKey,
        completed.p_response_envelope,
        {
          schema: 1,
          request_id: requestId,
          owner_id: ownerId,
          direction: "pc-to-phone-result",
          expires_at: expiresAt,
          recipient_device_id: clientDeviceId,
          recipient_key_id: clientKeyId,
        },
      ),
      response,
    );
    const events = await runOneJob(value, async () => response);
    assert.deepEqual(events, [
      {
        event: "relay_job_finished",
        requestId,
        status: "succeeded",
        errorCode: null,
        systemHttpStatus: 201,
        systemOperation: "run_cancel",
        runFingerprint,
        cancellationAcknowledged: cancelled,
      },
    ]);
  });
}

test("malformed and rejected cancellation responses never produce an acknowledgement", async () => {
  const value = await fixture();
  await setSystemRequest(value, {
    method: "POST",
    path: "/runs/00000000-0000-4000-8000-000000000006/cancel",
  });
  for (const override of [
    { status: 403 },
    { status: 500 },
    { body: '{"cancelled":"true"}' },
    { body: '{"cancelled":true,"private":"body"}' },
    { body: '[{"cancelled":true}]' },
    { body: "malformed-private-response" },
    { contentType: "application/problem+json" },
  ]) {
    const result = await executeRelayJob(value.job, value.config, {
      dispatch: async () => ({
        version: 1,
        status: 201,
        contentType: "application/json",
        body: '{"cancelled":true}',
        ...override,
      }),
      completeJob: async () => ({}),
    });
    assert.equal(result.systemOperation, "run_cancel");
    assert.equal(result.cancellationAcknowledged, null);
    assert.equal(JSON.stringify(result).includes("private"), false);
  }
});

test("another route returning a cancelled field is not a cancellation receipt", async () => {
  const value = await fixture();
  const result = await executeRelayJob(value.job, value.config, {
    dispatch: async () => ({
      version: 1,
      status: 200,
      contentType: "application/json",
      body: '{"cancelled":true}',
    }),
    completeJob: async () => ({}),
  });
  assert.equal("systemOperation" in result, false);
  assert.equal("cancellationAcknowledged" in result, false);
});

for (const status of [401, 403, 429]) {
  test(`reports System HTTP ${status} while preserving encrypted transport success`, async () => {
    const value = await fixture();
    const response = {
      version: 1,
      status,
      contentType: "application/json",
      body: JSON.stringify({ error: "synthetic-private-system-response" }),
    };
    let completed;
    const result = await executeRelayJob(value.job, value.config, {
      dispatch: async () => response,
      completeJob: async (args) => {
        completed = args;
        return { status: args.p_status };
      },
    });
    assert.equal(result.status, "succeeded");
    assert.equal(result.systemHttpStatus, status);
    assert.equal(completed.p_status, "succeeded");
    assert.equal(completed.p_error_code, null);
    assert.deepEqual(
      await openRelayJson(
        value.clientKeys.privateKey,
        completed.p_response_envelope,
        {
          schema: 1,
          request_id: requestId,
          owner_id: ownerId,
          direction: "pc-to-phone-result",
          expires_at: expiresAt,
          recipient_device_id: clientDeviceId,
          recipient_key_id: clientKeyId,
        },
      ),
      response,
    );

    const events = await runOneJob(value, async () => response);
    assert.deepEqual(events, [
      {
        event: "relay_job_finished",
        requestId,
        status: "succeeded",
        errorCode: null,
        systemHttpStatus: status,
      },
    ]);
    const publicMetadata = JSON.stringify({ result, events, completed });
    for (const privateValue of [
      "synthetic-private-system-response",
      "/conversations",
      ownerId,
      clientDeviceId,
      value.config.relayPcPrivateKey,
      value.config.workerPassword,
      `eyJ${"a".repeat(52)}`,
    ]) {
      assert.equal(publicMetadata.includes(privateValue), false);
    }
  });
}

test("exposes only integer System HTTP status values within 100 through 599", async () => {
  const value = await fixture();
  for (const status of [undefined, null, "401", 401.5, 99, 600, Infinity, {}]) {
    const result = await executeRelayJob(value.job, value.config, {
      dispatch: async () => ({ version: 1, status, body: "private-body" }),
      completeJob: async () => ({}),
    });
    assert.equal(result.status, "succeeded");
    assert.equal(result.systemHttpStatus, null);
  }
});

test("logs no System status or private error details when dispatch fails", async () => {
  const value = await fixture();
  const dispatch = async () => {
    throw new RelayDispatchError(
      "system_unavailable",
      "synthetic-private-error",
    );
  };
  const result = await executeRelayJob(value.job, value.config, {
    dispatch,
    completeJob: async () => ({}),
  });
  assert.equal(result.status, "failed");
  assert.equal("systemHttpStatus" in result, false);
  const events = await runOneJob(value, dispatch);
  assert.deepEqual(events, [
    {
      event: "relay_job_finished",
      requestId,
      status: "failed",
      errorCode: "system_unavailable",
      systemHttpStatus: null,
    },
  ]);
  assert.equal(
    JSON.stringify({ result, events }).includes("synthetic-private-error"),
    false,
  );
});

async function runOneJob(value, dispatch) {
  const controller = new AbortController();
  const events = [];
  await runRelayWorker(value.config, {
    dispatch,
    signal: controller.signal,
    log: (event) => events.push(event),
    client: {
      rpc: async (name, args) => {
        if (name === "ai_relay_claim_job") return value.job;
        assert.equal(name, "ai_relay_complete_job");
        controller.abort();
        return { status: args.p_status };
      },
    },
    wait: async () =>
      assert.fail("A single claimed job must finish without waiting."),
  });
  return events;
}

test("worker authenticates as its dedicated user and restricts RPC names", async () => {
  const calls = [];
  const client = new SupabaseRelayWorkerClient(
    {
      supabaseUrl: "https://project.supabase.co",
      supabasePublishableKey: "sb_publishable_test-key",
      workerEmail: "relay-worker@example.invalid",
      workerPassword: "synthetic-worker-password",
    },
    {
      fetchImpl: async (url, init) => {
        const parsed = new URL(url);
        calls.push({ path: parsed.pathname + parsed.search, init });
        if (parsed.pathname === "/auth/v1/token") {
          return Response.json({
            access_token: `eyJ${"a".repeat(60)}`,
            refresh_token: `eyJ${"b".repeat(60)}`,
            expires_in: 3600,
          });
        }
        return Response.json(null);
      },
    },
  );

  await client.rpc("ai_relay_claim_job", { p_lease_seconds: 180 });
  assert.equal(calls[0].path, "/auth/v1/token?grant_type=password");
  assert.equal(calls[1].path, "/rest/v1/rpc/ai_relay_claim_job");
  assert.equal(calls[1].init.headers.apikey, "sb_publishable_test-key");
  assert.match(calls[1].init.headers.Authorization, /^Bearer eyJ/u);
  await assert.rejects(client.rpc("ai_relay_cleanup", {}), /not allowlisted/i);
});
