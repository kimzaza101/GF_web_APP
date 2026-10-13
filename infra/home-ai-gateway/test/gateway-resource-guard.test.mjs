import assert from "node:assert/strict";
import test from "node:test";

import { createGatewayApp } from "../src/app.mjs";
import { loadConfig } from "../src/config.mjs";

test("legacy Gateway model routes also pass through the runtime resource guard", async () => {
  const config = loadConfig({ GATEWAY_TOKEN: "runtime-guard-test-token" });
  const guardedCalls = [];
  const modelResourceGuard = {
    async run({ model, role, operation }) {
      guardedCalls.push({ model, role });
      return operation();
    },
    async *stream({ model, role, operation }) {
      guardedCalls.push({ model, role });
      yield* operation();
    },
  };
  const ollama = {
    baseUrl: config.ollamaBaseUrl,
    async checkConnectivity() {
      return { ok: true, status: "connected" };
    },
    async checkHealth() {
      return { ok: true, installedModels: [] };
    },
    async chat() {
      return { model: config.defaultModel, message: { content: "ok" } };
    },
  };
  const embeddingClient = {
    async embed() {
      return { embedding: [0.1] };
    },
    async embedBatch() {
      return { embeddings: [[0.1]] };
    },
  };
  const plannerEngine = {
    fastModel: config.plannerModel,
    deepModel: config.deepModel,
    async planFast() {
      return { requires_tool_execution: false, tool_calls: [] };
    },
    async planDeep() {
      return { requires_tool_execution: false, tool_calls: [] };
    },
  };
  const { server } = createGatewayApp(config, {
    modelResourceGuard,
    ollama,
    embeddingClient,
    plannerEngine,
    systemPort: {
      async searchDocuments() {
        return [];
      },
    },
  });

  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const headers = {
      Authorization: `Bearer ${config.gatewayToken}`,
      "Content-Type": "application/json",
    };
    const post = async (path, body) =>
      fetch(`http://127.0.0.1:${address.port}${path}`, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      });

    const responses = [];
    responses.push(await post("/v1/embeddings/embed", { input: "test" }));
    responses.push(await post("/v1/planner/plan", { message: "test" }));
    responses.push(await post("/v1/deep-planner/plan", { message: "test" }));
    responses.push(
      await post("/v1/chat", {
        messages: [{ role: "user", content: "test" }],
      }),
    );
    assert.deepEqual(
      responses.map((response) => response.status),
      [200, 200, 200, 200],
    );
    assert.deepEqual(guardedCalls, [
      { model: config.embeddingModel, role: "classification_embedding" },
      { model: config.plannerModel, role: "fast_planner" },
      { model: config.deepModel, role: "deep_planner" },
      { model: config.defaultModel, role: "persona" },
    ]);
  } finally {
    if (server.listening) {
      await new Promise((resolve) => server.close(resolve));
    }
  }
});
