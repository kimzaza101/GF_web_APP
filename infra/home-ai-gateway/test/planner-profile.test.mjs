import assert from "node:assert/strict";
import test from "node:test";

import { PlannerEngine } from "../src/planner.mjs";
import { loadConfig } from "../src/config.mjs";
import { buildMemoryEmbeddingModelKey } from "../src/rev4/memory-embedding-profile.mjs";

test("fast and deep planners use their configured role models", async () => {
  const requests = [];
  const planner = new PlannerEngine(
    {
      async chat(request) {
        requests.push(request);
        return {
          model: request.model,
          total_duration: 1_000_000,
          message: { tool_calls: [] },
        };
      },
    },
    {
      defaultModel: "scb10x/llama3.1-typhoon2-8b-instruct",
      plannerModel: "qwen3.5:4b",
      deepModel: "qwen3.5:9b",
      numCtx: 8192,
      numPredict: 1024,
    },
  );

  const fast = await planner.planFast({ message: "วันนี้มีอะไรต้องทำบ้าง" });
  const deep = await planner.planDeep({ message: "วางแผนงานวันนี้" });

  assert.equal(loadConfig({}).routerModel, "qwen3:1.7b");
  assert.equal(fast.model_used, "qwen3.5:4b");
  assert.equal(deep.model_used, "qwen3.5:9b");
  assert.deepEqual(
    requests.map(({ model }) => model),
    ["qwen3.5:4b", "qwen3.5:9b"],
  );
  assert.deepEqual(
    requests.map(({ numCtx, numPredict }) => ({ numCtx, numPredict })),
    [
      { numCtx: 8192, numPredict: 512 },
      { numCtx: 8192, numPredict: 1024 },
    ],
  );
  assert.deepEqual(
    requests.map(({ think }) => think),
    [false, false],
  );
});

test("Gateway carries an explicit 16K context through config to both planners", async () => {
  const requests = [];
  const config = loadConfig({
    AI_CORE_CONTEXT_LIMIT: "16384",
    OLLAMA_NUM_CTX: "8192",
    OLLAMA_PLANNER_MODEL: "qwen3.5:4b",
    OLLAMA_DEEP_MODEL: "qwen3.5:9b",
  });
  const planner = new PlannerEngine(
    {
      async chat(request) {
        requests.push(request);
        return {
          model: request.model,
          total_duration: 1_000_000,
          message: { tool_calls: [] },
        };
      },
    },
    config,
  );

  await planner.planFast({ message: "วันนี้มีอะไรต้องทำบ้าง" });
  await planner.planDeep({ message: "ช่วยวางแผนงาน" });

  assert.equal(config.numCtx, 16384);
  assert.equal(config.routerModel, "qwen3:1.7b");
  assert.ok(config.allowedModels.includes("qwen3:1.7b"));
  assert.deepEqual(
    requests.map(({ model, numCtx }) => ({ model, numCtx })),
    [
      { model: "qwen3.5:4b", numCtx: 16384 },
      { model: "qwen3.5:9b", numCtx: 16384 },
    ],
  );
});

test("Gateway defaults to 8K when the machine-wide Ollama context is 16K", () => {
  const config = loadConfig({ OLLAMA_NUM_CTX: "16384" });

  assert.equal(config.numCtx, 8192);
});

test("deep planner cannot exceed the configured 8K context profile", async () => {
  let request;
  const planner = new PlannerEngine(
    {
      async chat(value) {
        request = value;
        return { model: value.model, message: { tool_calls: [] } };
      },
    },
    {
      plannerModel: "qwen3.5:4b",
      deepModel: "qwen3.5:9b",
      numCtx: 8192,
      numPredict: 1024,
    },
  );

  await planner.planDeep({ message: "วางแผนงานวันนี้" });

  assert.equal(request.numCtx, 8192);
  assert.equal(request.numPredict, 1024);
});

test("fast planner honors an explicit allowlisted model override", async () => {
  let requestedModel = null;
  const planner = new PlannerEngine(
    {
      async chat({ model }) {
        requestedModel = model;
        return { model, message: { tool_calls: [] }, total_duration: 0 };
      },
    },
    { defaultModel: "persona-model", plannerModel: "planner-model" },
  );

  await planner.planFast({
    message: "ทดสอบ",
    modelOverride: "explicit-test-model",
  });
  assert.equal(requestedModel, "explicit-test-model");
});

test("vector Memory config requires a digest-derived local EmbeddingGemma profile", () => {
  const model = "embeddinggemma:latest";
  const digest = "ab".repeat(32);
  const env = {
    OLLAMA_BASE_URL: "http://127.0.0.1:11435",
    EMBEDDING_MODEL: model,
    EMBEDDING_MODEL_DIGEST: digest,
    AI_VECTOR_MEMORY_ENABLED: "true",
    AI_MEMORY_MIN_SIMILARITY: "0.42",
    AI_MEMORY_EMBEDDING_MODEL_KEY: buildMemoryEmbeddingModelKey(model, digest),
  };
  const config = loadConfig(env);
  assert.equal(config.embeddingModelDigest, digest);
  assert.equal(
    config.memoryEmbeddingModelKey,
    `${model}@${digest}/eg-ollama-rqd-v2-d512`,
  );

  assert.throws(
    () => loadConfig({ ...env, AI_MEMORY_EMBEDDING_MODEL_KEY: model }),
    /supported 512D or legacy 768D profile/,
  );
  assert.throws(
    () =>
      loadConfig({
        ...env,
        OLLAMA_BASE_URL: "https://embedding.example.com",
      }),
    /requires Ollama on loopback/,
  );
});
