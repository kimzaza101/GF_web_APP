import assert from "node:assert/strict";
import test from "node:test";

import { loadConfig } from "../src/config.mjs";
import { LiveModelProvider } from "../src/rev4/live-model-provider.mjs";
import { RuntimeResourceGuard } from "../src/rev4/runtime-resource-guard.mjs";

test("Persona preparation loads only the configured model with an empty prompt and keeps the existing reserve and keep-alive", async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  const calls = [];
  const roles = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ done: true, response: "" }));
  };
  const provider = new LiveModelProvider({
    ollamaBaseUrl: "http://127.0.0.1:11434",
    personaModel: "persona-test",
    personaKeepAlive: "30m",
    numCtx: 8192,
    modelResourceGuard: {
      run: async ({ model, role, operation }) => {
        roles.push({ model, role });
        return operation();
      },
    },
  });
  await provider.preloadPersona();
  assert.deepEqual(roles, [{ model: "persona-test", role: "persona" }]);
  assert.deepEqual(calls, [
    {
      url: "http://127.0.0.1:11434/api/generate",
      body: {
        model: "persona-test",
        prompt: "",
        stream: false,
        keep_alive: "30m",
        options: { num_ctx: 8192 },
      },
    },
  ]);
  provider.modelResourceGuard = {
    run: async () => {
      throw new Error("reserve refused");
    },
  };
  await assert.rejects(provider.preloadPersona(), /reserve refused/);
  assert.equal(calls.length, 1);
  provider.personaKeepAlive = "0";
  await provider.preloadPersona();
  assert.equal(calls.length, 1);
});

test("role-based Ollama keep-alive defaults and environment overrides are bounded", () => {
  const defaults = loadConfig({});
  assert.deepEqual(
    [
      defaults.personaKeepAlive,
      defaults.routerKeepAlive,
      defaults.plannerKeepAlive,
      defaults.deepPlannerKeepAlive,
      defaults.embeddingKeepAlive,
    ],
    ["30m", "2m", "2m", "2m", "30m"],
  );

  const configured = loadConfig({
    OLLAMA_PERSONA_KEEP_ALIVE: "60m",
    OLLAMA_ROUTER_KEEP_ALIVE: "90s",
    OLLAMA_PLANNER_KEEP_ALIVE: "3m",
    OLLAMA_DEEP_KEEP_ALIVE: "4m",
    OLLAMA_EMBEDDING_KEEP_ALIVE: "45m",
  });
  assert.deepEqual(
    [
      configured.personaKeepAlive,
      configured.routerKeepAlive,
      configured.plannerKeepAlive,
      configured.deepPlannerKeepAlive,
      configured.embeddingKeepAlive,
    ],
    ["60m", "90s", "3m", "4m", "45m"],
  );
  assert.equal(
    loadConfig({ OLLAMA_PERSONA_KEEP_ALIVE: "0" }).personaKeepAlive,
    "0",
  );
  assert.throws(
    () => loadConfig({ OLLAMA_PERSONA_KEEP_ALIVE: "forever" }),
    /positive Ollama duration/u,
  );
  assert.throws(
    () => loadConfig({ OLLAMA_EMBEDDING_KEEP_ALIVE: "25h" }),
    /cannot exceed 24 hours/u,
  );
});

test("LiveModelProvider sends keep_alive for each configured model role", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const calls = [];
  globalThis.fetch = async (url, init) => {
    const pathname = new URL(url).pathname;
    const body = JSON.parse(init.body);
    calls.push({ pathname, model: body.model, keepAlive: body.keep_alive });
    if (pathname === "/api/embeddings") {
      return Response.json({ embedding: Array(768).fill(0.1) });
    }
    if (body.model === "persona-test") {
      return new Response('{"message":{"content":"hello"},"done":true}\n', {
        headers: { "Content-Type": "application/x-ndjson" },
      });
    }
    if (body.model === "router-test") {
      return Response.json({ message: { content: '{"intent":"CHAT"}' } });
    }
    if (body.model === "planner-test" || body.model === "deep-test") {
      return Response.json({ message: { tool_calls: [] } });
    }
    if (body.model === "embedding-test") {
      return Response.json({ embedding: Array(768).fill(0.1) });
    }
    assert.fail(`Unexpected model request: ${body.model}`);
  };

  const config = loadConfig({
    OLLAMA_PERSONA_MODEL: "persona-test",
    OLLAMA_ROUTER_MODEL: "router-test",
    OLLAMA_PLANNER_MODEL: "planner-test",
    OLLAMA_DEEP_MODEL: "deep-test",
    EMBEDDING_MODEL: "embedding-test",
    OLLAMA_PERSONA_KEEP_ALIVE: "60m",
    OLLAMA_ROUTER_KEEP_ALIVE: "90s",
    OLLAMA_PLANNER_KEEP_ALIVE: "3m",
    OLLAMA_DEEP_KEEP_ALIVE: "4m",
    OLLAMA_EMBEDDING_KEEP_ALIVE: "45m",
  });
  const provider = new LiveModelProvider({
    ...config,
    ollamaBaseUrl: "http://127.0.0.1:11434",
  });

  assert.equal(await provider.classifyIntent({ message: "hello" }), "CHAT");
  for await (const chunk of provider.streamText({
    messages: [{ role: "user", text: "hello" }],
  })) {
    assert.equal(typeof chunk, "string");
  }
  await provider.planTool({
    message: "agenda",
    allowedTools: [
      {
        publicName: "get_today_agenda",
        argumentsSchema: { type: "object", properties: {} },
      },
    ],
  });
  await provider.planSteps({
    message: "agenda",
    allowedTools: [
      {
        publicName: "get_today_agenda",
        argumentsSchema: { type: "object", properties: {} },
      },
    ],
    toolBudget: 1,
  });
  await provider.extractMemoryCandidate({ transcript: [] });
  await provider.embed({ text: "query" });

  assert.deepEqual(
    calls.map(({ model, keepAlive }) => [model, keepAlive]),
    [
      ["router-test", "90s"],
      ["persona-test", "60m"],
      ["planner-test", "3m"],
      ["deep-test", "4m"],
      ["planner-test", "3m"],
      ["embedding-test", "45m"],
    ],
  );
});

test("single-model guard unloads a retained model before the next serialized role", async () => {
  let runningModels = [];
  const generationBodies = [];
  const guard = new RuntimeResourceGuard({
    maxLoadedModels: 1,
    readFreeHostBytes: () => 16 * 1024 ** 3,
    readFreeGpuMiB: () => 12_000,
    fetchImpl: async (url, init = {}) => {
      const pathname = new URL(url).pathname;
      if (pathname === "/api/generate") {
        const body = JSON.parse(init.body);
        generationBodies.push(body);
        runningModels = runningModels.filter(
          (model) => model.name !== body.model,
        );
        return {
          ok: true,
          arrayBuffer: async () => new ArrayBuffer(0),
        };
      }
      return { ok: true, json: async () => ({ models: runningModels }) };
    },
  });
  const provider = new LiveModelProvider({
    ollamaBaseUrl: "http://127.0.0.1:11434",
    personaModel: "persona-test",
    routerModel: "router-test",
    personaKeepAlive: "30m",
    routerKeepAlive: "2m",
    modelResourceGuard: guard,
  });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    runningModels = [{ name: body.model }];
    if (body.stream === true) {
      return new Response('{"message":{"content":"hello"},"done":true}\n', {
        headers: { "Content-Type": "application/x-ndjson" },
      });
    }
    return Response.json({ message: { content: '{"intent":"CHAT"}' } });
  };
  try {
    await provider.classifyIntent({ message: "hello" });
    assert.equal(runningModels[0].name, "router-test");
    for await (const chunk of provider.streamText({
      messages: [{ role: "user", text: "hello" }],
    })) {
      assert.equal(typeof chunk, "string");
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.deepEqual(generationBodies, [
    { model: "router-test", prompt: "", stream: false, keep_alive: 0 },
  ]);
  assert.deepEqual(runningModels, [{ name: "persona-test" }]);
});
