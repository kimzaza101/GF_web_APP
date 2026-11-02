import assert from "node:assert/strict";
import test from "node:test";
import { createGatewayApp } from "../src/app.mjs";
import { loadConfig } from "../src/config.mjs";
import {
  OpenAICompatibleModelProvider,
  toOpenAIChatBody,
} from "../src/rev4/openai-compatible-model-provider.mjs";

const BASE = "https://llm.example.test/v1beta/openai";
const REMOTE_ENV = {
  AI_PROVIDER: "openai_compat",
  AI_API_BASE_URL: BASE,
  AI_API_KEY: "fixture-only-key",
  AI_PERSONA_MODEL: "persona-model",
  AI_ROUTER_MODEL: "router-model",
  AI_PLANNER_MODEL: "planner-model",
  AI_EMBEDDING_MODEL: "embed-model",
};

function provider(extra = {}) {
  return new OpenAICompatibleModelProvider({
    apiBaseUrl: `${BASE}/`,
    apiKey: "fixture-only-key",
    personaModel: "persona-model",
    routerModel: "router-model",
    plannerModel: "planner-model",
    embeddingModel: "embed-model",
    memoryEmbeddingModelKey: "embed-model/oai-compat-v1-d768",
    ...extra,
  });
}

async function withFetch(handler, run) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init, body: JSON.parse(init.body) });
    return handler(calls.at(-1));
  };
  try {
    await run(calls);
  } finally {
    globalThis.fetch = original;
  }
}

const json = (value, status = 200) =>
  new Response(JSON.stringify(value), { status });

function sse(chunks) {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
        controller.close();
      },
    }),
    { status: 200 },
  );
}

const delta = (content) =>
  `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;

test("request translation maps Ollama options to OpenAI fields", () => {
  const body = toOpenAIChatBody(
    {
      model: "m",
      messages: [{ role: "user", content: "hi" }],
      stream: false,
      think: false,
      format: { type: "object" },
      options: { temperature: 0, num_ctx: 2048, num_predict: 32 },
    },
    "none",
  );
  assert.deepEqual(body, {
    model: "m",
    messages: [{ role: "user", content: "hi" }],
    stream: false,
    temperature: 0,
    max_tokens: 32,
    response_format: {
      type: "json_schema",
      json_schema: { name: "response", schema: { type: "object" } },
    },
    reasoning_effort: "none",
  });
});

test("disableThinking turns off chat-template reasoning only for think:false", () => {
  const request = (think) =>
    toOpenAIChatBody({ model: "m", messages: [], think }, "", true);
  assert.deepEqual(request(false).chat_template_kwargs, {
    enable_thinking: false,
  });
  assert.equal(request(undefined).chat_template_kwargs, undefined);
  assert.equal(
    toOpenAIChatBody({ model: "m", messages: [], think: false })
      .chat_template_kwargs,
    undefined,
  );
});

test("intent routing uses the hosted endpoint with bearer auth", async () => {
  await withFetch(
    () => json({ choices: [{ message: { content: '{"intent":"TOOL"}' } }] }),
    async (calls) => {
      assert.equal(
        await provider().classifyIntent({ message: "งานค้าง" }),
        "TOOL",
      );
      assert.equal(calls[0].url, `${BASE}/chat/completions`);
      assert.equal(
        calls[0].init.headers.Authorization,
        "Bearer fixture-only-key",
      );
      assert.equal(calls[0].body.model, "router-model");
    },
  );
});

test("persona stream converts split SSE frames and drops think blocks", async () => {
  const frames =
    delta("<think>secret</think>สวัสดี") + delta("ค่ะ") + "data: [DONE]\n\n";
  const split = [frames.slice(0, 17), frames.slice(17, 60), frames.slice(60)];
  await withFetch(
    () => sse(split),
    async () => {
      let text = "";
      for await (const chunk of provider().streamText({
        messages: [{ role: "user", text: "hi" }],
      })) {
        text += chunk;
      }
      assert.equal(text, "สวัสดีค่ะ");
    },
  );
});

test("malformed SSE fails closed", async () => {
  await withFetch(
    () => sse(["data: {not json}\n\n"]),
    async () => {
      await assert.rejects(
        (async () => {
          const tokens = [];
          for await (const token of provider().streamText({ messages: [] })) {
            tokens.push(token);
          }
        })(),
        (error) => error.code === "MODEL_UNAVAILABLE",
      );
    },
  );
});

test("tool planning returns the authorized call with parsed string arguments", async () => {
  await withFetch(
    () =>
      json({
        choices: [
          {
            message: {
              content: null,
              tool_calls: [
                {
                  type: "function",
                  function: {
                    name: "get_today_agenda",
                    arguments: '{"limit":3}',
                  },
                },
              ],
            },
          },
        ],
      }),
    async (calls) => {
      const proposal = await provider().planTool({
        message: "วันนี้มีอะไร",
        allowedTools: [
          {
            publicName: "get_today_agenda",
            executorKey: "agenda.today",
            argumentsSchema: { type: "object", properties: {} },
          },
        ],
      });
      assert.deepEqual(proposal, {
        publicName: "get_today_agenda",
        executorKey: "agenda.today",
        arguments: { limit: 3 },
      });
      assert.equal(calls[0].body.tools[0].function.name, "get_today_agenda");
    },
  );
});

test("rate limiting surfaces as MODEL_UNAVAILABLE", async () => {
  await withFetch(
    () => json({ error: { message: "quota" } }, 429),
    async () => {
      await assert.rejects(
        provider().classifyIntent({ message: "x" }),
        (error) =>
          error.code === "MODEL_UNAVAILABLE" && /429/u.test(error.message),
      );
    },
  );
});

test("Memory embeddings are pinned, truncated to 768D and normalized", async () => {
  const raw = Array.from({ length: 3072 }, (_, index) => (index < 768 ? 2 : 9));
  await withFetch(
    () => json({ data: [{ embedding: raw }] }),
    async (calls) => {
      const vector = await provider().embed({
        text: "โปรเจกต์",
        purpose: "query",
      });
      assert.equal(vector.length, 768);
      assert.ok(Math.abs(Math.hypot(...vector) - 1) < 1e-9);
      assert.equal(calls[0].url, `${BASE}/embeddings`);
      assert.equal(calls[0].body.dimensions, 768);
    },
  );
  await assert.rejects(
    provider({ memoryEmbeddingModelKey: "other/oai-compat-v1-d768" }).embed({
      text: "x",
      purpose: "document",
    }),
    (error) => error.code === "MEMORY_UNAVAILABLE",
  );
});

test("config requires credentials, https and explicit models for hosted AI", () => {
  assert.throws(
    () => loadConfig({ ...REMOTE_ENV, AI_API_KEY: "" }),
    /requires AI_API_BASE_URL and AI_API_KEY/u,
  );
  assert.throws(
    () =>
      loadConfig({ ...REMOTE_ENV, AI_API_BASE_URL: "http://llm.example.test" }),
    /must be an https URL/u,
  );
  assert.throws(
    () => loadConfig({ ...REMOTE_ENV, AI_ROUTER_MODEL: "" }),
    /requires AI_ROUTER_MODEL/u,
  );
  assert.throws(
    () => loadConfig({ AI_PROVIDER: "other" }),
    /AI_PROVIDER must be/u,
  );
  const config = loadConfig(REMOTE_ENV);
  assert.equal(config.deepModel, "planner-model");
  assert.equal(config.routerModel, "router-model");
});

test("hosted vector Memory requires the remote profile key", () => {
  const memoryEnv = {
    ...REMOTE_ENV,
    AI_VECTOR_MEMORY_ENABLED: "true",
    AI_MEMORY_MIN_SIMILARITY: "0.35",
  };
  assert.throws(
    () =>
      loadConfig({
        ...memoryEnv,
        AI_MEMORY_EMBEDDING_MODEL_KEY: "embed-model/eg-ollama-rqd-v2-d512",
      }),
    /oai-compat-v1-d768/u,
  );
  const config = loadConfig({
    ...memoryEnv,
    AI_MEMORY_EMBEDDING_MODEL_KEY: "embed-model/oai-compat-v1-d768",
  });
  assert.doesNotThrow(() => createGatewayApp(config));
});

test("factory selects the hosted provider without a resource guard", () => {
  const { modelProvider } = createGatewayApp(loadConfig(REMOTE_ENV));
  assert.ok(modelProvider instanceof OpenAICompatibleModelProvider);
  assert.equal(modelProvider.modelResourceGuard, null);
  assert.equal(modelProvider.apiBaseUrl, BASE);
});

test("remote memory key accepts Workers AI model paths and keeps the 768D profile", async () => {
  const {
    buildRemoteMemoryEmbeddingModelKey,
    memoryEmbeddingDimensionsForModelKey,
  } = await import("../src/rev4/memory-embedding-profile.mjs");
  const key = buildRemoteMemoryEmbeddingModelKey(
    "@cf/google/embeddinggemma-300m",
  );
  assert.equal(key, "@cf/google/embeddinggemma-300m/oai-compat-v1-d768");
  assert.equal(memoryEmbeddingDimensionsForModelKey(key), 768);
  assert.equal(
    buildRemoteMemoryEmbeddingModelKey("text-embedding-004"),
    "text-embedding-004/oai-compat-v1-d768",
  );
  for (const bad of ["", "@", "a//b", "a/", "/a", "a b", "x".repeat(97)]) {
    assert.throws(() => buildRemoteMemoryEmbeddingModelKey(bad), TypeError);
  }
});
