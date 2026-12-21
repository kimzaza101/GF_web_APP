import assert from "node:assert/strict";
import test from "node:test";
import { validateAuthorization } from "../src/auth.mjs";
import { loadConfig } from "../src/config.mjs";
import { createGatewayApp } from "../src/app.mjs";
import { buildMemoryEmbeddingModelKey } from "../src/rev4/memory-embedding-profile.mjs";

test("Auth: validates Bearer token with timing-safe comparison", () => {
  const secret = "test-secret-token-123456";

  // Server misconfigured
  const noSecret = validateAuthorization("Bearer token", "");
  assert.equal(noSecret.valid, false);
  assert.equal(noSecret.status, 500);

  // Missing header
  const noHeader = validateAuthorization(undefined, secret);
  assert.equal(noHeader.valid, false);
  assert.equal(noHeader.status, 401);

  // Wrong format
  const badFormat = validateAuthorization("Basic dXNlcjpwYXNz", secret);
  assert.equal(badFormat.valid, false);
  assert.equal(badFormat.status, 401);

  // Wrong token (different length)
  const wrongLen = validateAuthorization("Bearer short", secret);
  assert.equal(wrongLen.valid, false);
  assert.equal(wrongLen.status, 401);

  // Wrong token (same length)
  const wrongSameLen = validateAuthorization(
    "Bearer test-secret-token-999999",
    secret,
  );
  assert.equal(wrongSameLen.valid, false);
  assert.equal(wrongSameLen.status, 401);

  // Correct token
  const valid = validateAuthorization(`Bearer ${secret}`, secret);
  assert.equal(valid.valid, true);
});

test("Config: loads defaults and model whitelist correctly", () => {
  const config = loadConfig({
    PORT: "3050",
    GATEWAY_TOKEN: "abc",
    OLLAMA_MODEL: "qwen2.5-coder:7b",
    OLLAMA_FALLBACK_MODELS: "qwen3.5:9b, qwen3:4b",
    MAX_BODY_BYTES: "50000",
  });

  assert.equal(config.port, 3050);
  assert.equal(config.gatewayToken, "abc");
  assert.equal(config.defaultModel, "qwen2.5-coder:7b");
  assert.ok(config.allowedModels.includes("qwen2.5-coder:7b"));
  assert.ok(config.allowedModels.includes("qwen3.5:9b"));
  assert.ok(config.allowedModels.includes("qwen3:4b"));
  assert.equal(config.maxBodyBytes, 50000);
});

test("Gateway App: enforces health, auth, body limits, and schema validation", async () => {
  const testToken = "secure-test-token-777";
  const { server } = createGatewayApp({
    port: 0,
    host: "127.0.0.1",
    gatewayToken: testToken,
    ollamaBaseUrl: "http://127.0.0.1:11434",
    defaultModel: "qwen2.5-coder:7b",
    personaModel: "scb10x/llama3.1-typhoon2-8b-instruct",
    routerModel: "qwen3:1.7b",
    plannerModel: "qwen3.5:4b",
    deepModel: "qwen3.5:9b",
    allowedModels: ["qwen2.5-coder:7b", "qwen3.5:9b"],
    numCtx: 8192,
    embeddingModel: "embeddinggemma:latest",
    vectorMemoryEnabled: false,
    automaticMemoryEnabled: false,
    audioEnabled: false,
    numGpu: 0,
    timeoutMs: 10000,
    maxBodyBytes: 1024,
    maxConcurrentRequests: 1,
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // Process liveness is fast and independent from Ollama readiness.
    const liveRes = await fetch(`${baseUrl}/health/live`);
    assert.equal(liveRes.status, 200);
    const liveBody = await liveRes.json();
    assert.deepEqual(liveBody.service, "gateway");
    assert.deepEqual(liveBody.status, "ok");
    assert.ok(Number.isInteger(liveBody.gateway.uptime_seconds));

    // 1. GET /health is public on loopback and checks model readiness.
    const healthRes = await fetch(`${baseUrl}/health`);
    assert.equal(healthRes.status === 200 || healthRes.status === 503, true);
    const healthBody = await healthRes.json();
    assert.ok(healthBody.gateway);
    assert.ok(healthBody.ollama);
    assert.deepEqual(healthBody.gateway.ai_core, {
      persona_model: "scb10x/llama3.1-typhoon2-8b-instruct",
      router_model: "qwen3:1.7b",
      fast_planner_model: "qwen3.5:4b",
      deep_planner_model: "qwen3.5:9b",
      context_limits: {
        standard: 8192,
        router: 2048,
        memory_extraction: 4096,
      },
      memory: {
        vector_enabled: false,
        automatic_capture_enabled: false,
        embedding_profile_configured: false,
        embedding_model: null,
        embedding_profile_key: null,
        embedding_dimensions: null,
      },
      audio_enabled: false,
      preparation: { state: "idle", reason: null, speech: "disabled" },
    });
    assert.equal(JSON.stringify(healthBody).includes(testToken), false);

    // 2. POST /v1/chat without auth -> 401
    const unauthRes = await fetch(`${baseUrl}/v1/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content: "hi" }] }),
    });
    assert.equal(unauthRes.status, 401);

    // 3. POST /v1/chat with wrong token -> 401
    const wrongAuthRes = await fetch(`${baseUrl}/v1/chat`, {
      method: "POST",
      headers: {
        Authorization: "Bearer wrong-token-xyz",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ messages: [{ role: "user", content: "hi" }] }),
    });
    assert.equal(wrongAuthRes.status, 401);

    // 4. POST /v1/chat with missing messages -> 400
    const emptyMsgRes = await fetch(`${baseUrl}/v1/chat`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${testToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ messages: [] }),
    });
    assert.equal(emptyMsgRes.status, 400);

    // 5. POST /v1/chat with invalid message format -> 400
    const badMsgRes = await fetch(`${baseUrl}/v1/chat`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${testToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ messages: [{ text: "hi" }] }),
    });
    assert.equal(badMsgRes.status, 400);

    // 6. POST /v1/chat with payload exceeding max body limit (1024 bytes) -> 413
    const hugeContent = "x".repeat(2000);
    const hugeRes = await fetch(`${baseUrl}/v1/chat`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${testToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messages: [{ role: "user", content: hugeContent }],
      }),
    }).catch(() => ({ status: 413 }));
    assert.equal(hugeRes.status, 413);

    // 7. POST /v1/chat with unallowed model -> 400
    const badModelRes = await fetch(`${baseUrl}/v1/chat`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${testToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "unauthorized-malicious-model:latest",
        messages: [{ role: "user", content: "hi" }],
      }),
    });
    assert.equal(badModelRes.status, 400);

    // 8. POST /v1/embeddings/embed with missing input -> 400
    const badEmbedRes = await fetch(`${baseUrl}/v1/embeddings/embed`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${testToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({}),
    });
    assert.equal(badEmbedRes.status, 400);

    // 9. POST /v1/planner/plan with payload exceeding max body limit -> 413
    const hugePlannerRes = await fetch(`${baseUrl}/v1/planner/plan`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${testToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ message: "x".repeat(2000) }),
    }).catch(() => ({ status: 413 }));
    assert.equal(hugePlannerRes.status, 413);

    // 10. Nonexistent route -> 404
    const notFoundRes = await fetch(`${baseUrl}/random-route`);
    assert.equal(notFoundRes.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("Gateway App: concurrency limit rejects excess requests with 429 BUSY", async () => {
  const testToken = "secure-test-token-concurrency";
  const { server } = createGatewayApp({
    port: 0,
    host: "127.0.0.1",
    gatewayToken: testToken,
    ollamaBaseUrl: "http://127.0.0.1:11434",
    defaultModel: "qwen2.5-coder:7b",
    allowedModels: ["qwen2.5-coder:7b"],
    numGpu: 0,
    timeoutMs: 10000,
    maxBodyBytes: 1024,
    maxConcurrentRequests: 0, // Zero allowance forces immediate 429
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const res = await fetch(`${baseUrl}/v1/chat`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${testToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ messages: [{ role: "user", content: "hi" }] }),
    });

    assert.equal(res.status, 429);
    assert.equal(res.headers.get("retry-after"), "3");
    const body = await res.json();
    assert.equal(body.error?.code, "BUSY");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("Gateway health reports the exact configured Memory embedding profile", async () => {
  const digest = "ab".repeat(32);
  const profileKey = buildMemoryEmbeddingModelKey(
    "embeddinggemma:latest",
    digest,
  );
  const config = loadConfig({
    AI_VECTOR_MEMORY_ENABLED: "true",
    AI_AUTOMATIC_MEMORY_ENABLED: "true",
    AI_MEMORY_MIN_SIMILARITY: "0.8",
    EMBEDDING_MODEL_DIGEST: digest,
    AI_MEMORY_EMBEDDING_MODEL_KEY: profileKey,
  });
  const { server } = createGatewayApp(config, {
    ollama: {
      checkConnectivity: async () => ({ ok: true, status: "connected" }),
      checkHealth: async () => {
        throw new Error("Health must not load the Ollama model inventory.");
      },
    },
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const response = await fetch(
      `http://127.0.0.1:${server.address().port}/health`,
    );
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.ollama.model_inventory_checked, false);
    assert.deepEqual(body.gateway.ai_core.memory, {
      vector_enabled: true,
      automatic_capture_enabled: true,
      embedding_profile_configured: true,
      embedding_model: "embeddinggemma:latest",
      embedding_profile_key: profileKey,
      embedding_dimensions: 512,
    });
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

test("Gateway separates process liveness from Ollama readiness", async () => {
  let connectivityChecks = 0;
  const { server } = createGatewayApp(loadConfig({}), {
    ollama: {
      checkConnectivity: async () => {
        connectivityChecks += 1;
        return { ok: true, status: "connected", version: "test" };
      },
      checkHealth: async () => {
        throw new Error("Model inventory lookup must stay off liveness.");
      },
    },
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const response = await fetch(
      `http://127.0.0.1:${server.address().port}/health`,
    );
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.ollama.ok, true);
    assert.equal(body.ollama.model_inventory_checked, false);

    const checksBeforeLiveness = connectivityChecks;
    const liveResponse = await fetch(
      `http://127.0.0.1:${server.address().port}/health/live`,
    );
    const liveBody = await liveResponse.json();

    assert.equal(liveResponse.status, 200);
    assert.equal(liveBody.service, "gateway");
    assert.equal(connectivityChecks, checksBeforeLiveness);
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
