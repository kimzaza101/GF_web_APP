import assert from "node:assert/strict";
import test from "node:test";
import { createGatewayApp } from "../src/app.mjs";

test("Model Layer Endpoints: validates Auth and Schema on all dedicated endpoints", async () => {
  const testToken = "models-layer-test-token-999";
  const { server } = createGatewayApp({
    port: 0,
    host: "127.0.0.1",
    gatewayToken: testToken,
    ollamaBaseUrl: "http://127.0.0.1:11434",
    defaultModel: "qwen2.5-coder:7b",
    deepModel: "qwen3.5:9b",
    embeddingModel: "nomic-embed-text",
    allowedModels: ["qwen2.5-coder:7b", "qwen3.5:9b", "nomic-embed-text"],
    numGpu: 0,
    timeoutMs: 5000,
    maxBodyBytes: 10240,
    maxConcurrentRequests: 1,
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  const authHeaders = {
    Authorization: `Bearer ${testToken}`,
    "Content-Type": "application/json",
  };

  try {
    // 1. /v1/embeddings/embed Auth & Validation
    const unauthEmbed = await fetch(`${baseUrl}/v1/embeddings/embed`, {
      method: "POST",
    });
    assert.equal(unauthEmbed.status, 401);

    const badEmbed = await fetch(`${baseUrl}/v1/embeddings/embed`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({}),
    });
    assert.equal(badEmbed.status, 400);

    // 2. /v1/planner/plan Auth & Validation
    const unauthPlan = await fetch(`${baseUrl}/v1/planner/plan`, {
      method: "POST",
    });
    assert.equal(unauthPlan.status, 401);

    const badPlan = await fetch(`${baseUrl}/v1/planner/plan`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({}),
    });
    assert.equal(badPlan.status, 400);

    // 3. /v1/deep-planner/plan Auth & Validation
    const unauthDeep = await fetch(`${baseUrl}/v1/deep-planner/plan`, {
      method: "POST",
    });
    assert.equal(unauthDeep.status, 401);

    const badDeep = await fetch(`${baseUrl}/v1/deep-planner/plan`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({}),
    });
    assert.equal(badDeep.status, 400);

    // 4. /v1/persona/speak Auth
    const unauthPersona = await fetch(`${baseUrl}/v1/persona/speak`, {
      method: "POST",
    });
    assert.equal(unauthPersona.status, 401);

    // 5. /v1/assistant/chat Auth & Validation
    const unauthChat = await fetch(`${baseUrl}/v1/assistant/chat`, {
      method: "POST",
    });
    assert.equal(unauthChat.status, 401);

    const badChat = await fetch(`${baseUrl}/v1/assistant/chat`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({}),
    });
    assert.equal(badChat.status, 400);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
