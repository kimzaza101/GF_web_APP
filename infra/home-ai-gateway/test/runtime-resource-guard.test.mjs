import assert from "node:assert/strict";
import test from "node:test";

import {
  LiveModelProvider,
  MIN_DEEP_START_FREE_HOST_BYTES,
  MIN_LOADED_FREE_GPU_MIB,
  MIN_LOADED_FREE_HOST_BYTES,
  MIN_START_FREE_GPU_MIB,
  MIN_START_FREE_HOST_BYTES,
  RuntimeResourceGuard,
} from "../src/rev4/index.mjs";

const GiB = 1024 ** 3;

function makeGuard({
  models = [],
  hostBytes = 12 * GiB,
  readFreeHostBytes = () => hostBytes,
  gpuMiB = 12_000,
  gpuRequired = true,
  maxLoadedModels = null,
  fetchImpl = async () => ({ ok: true, json: async () => ({ models }) }),
  readFreeGpuMiB = () => gpuMiB,
} = {}) {
  return new RuntimeResourceGuard({
    fetchImpl,
    readFreeHostBytes,
    readFreeGpuMiB,
    gpuRequired,
    maxLoadedModels,
  });
}

test("new DeepPlanner loads require 10 GiB host RAM and 4 GiB VRAM", async () => {
  const guard = makeGuard({ hostBytes: MIN_DEEP_START_FREE_HOST_BYTES - 1 });
  await assert.rejects(
    () => guard.assertCanStart({ model: "qwen3.5:9b", role: "deep_planner" }),
    (error) => error.code === "MODEL_UNAVAILABLE",
  );

  const ready = makeGuard({
    hostBytes: MIN_DEEP_START_FREE_HOST_BYTES,
    gpuMiB: MIN_START_FREE_GPU_MIB,
  });
  const result = await ready.assertCanStart({
    model: "qwen3.5:9b",
    role: "deep_planner",
  });
  assert.equal(result.alreadyLoaded, false);
});

test("other new model roles require 8 GiB host RAM and 4 GiB VRAM", async () => {
  const lowRam = makeGuard({
    hostBytes: MIN_START_FREE_HOST_BYTES - 1,
    gpuMiB: 13_000,
  });
  await assert.rejects(
    () =>
      lowRam.assertCanStart({ model: "router:latest", role: "intent_router" }),
    (error) =>
      error.code === "MODEL_UNAVAILABLE" &&
      error.resourceReason === "host_memory_reserve",
  );

  const lowVram = makeGuard({
    hostBytes: 12 * GiB,
    gpuMiB: MIN_START_FREE_GPU_MIB - 1,
  });
  await assert.rejects(
    () =>
      lowVram.assertCanStart({ model: "router:latest", role: "intent_router" }),
    (error) =>
      error.code === "MODEL_UNAVAILABLE" &&
      error.resourceReason === "gpu_memory_reserve",
  );

  const ready = makeGuard({ hostBytes: MIN_START_FREE_HOST_BYTES });
  assert.equal(
    (
      await ready.assertCanStart({
        model: "router:latest",
        role: "intent_router",
      })
    ).alreadyLoaded,
    false,
  );
});

test("a resident model uses the 3.5 GiB RAM and 2 GiB VRAM reserve", async () => {
  const loaded = [{ name: "qwen3.5:9b" }];
  const low = makeGuard({
    models: loaded,
    hostBytes: MIN_LOADED_FREE_HOST_BYTES - 1,
    gpuMiB: MIN_LOADED_FREE_GPU_MIB,
  });
  await assert.rejects(
    () => low.assertCanStart({ model: "qwen3.5:9b", role: "deep_planner" }),
    (error) => error.code === "MODEL_UNAVAILABLE",
  );

  const ready = makeGuard({
    models: loaded,
    hostBytes: MIN_LOADED_FREE_HOST_BYTES,
    gpuMiB: MIN_LOADED_FREE_GPU_MIB,
  });
  assert.deepEqual(
    await ready.assertCanStart({ model: "qwen3.5:9b", role: "deep_planner" }),
    { alreadyLoaded: true, role: "deep_planner" },
  );
});

test("single-model runtime unloads the last Gateway-managed model before DeepPlanner", async () => {
  let runningModels = [];
  const unloadRequests = [];
  const guard = makeGuard({
    maxLoadedModels: "1",
    readFreeHostBytes: () =>
      runningModels.length === 0 ? 14 * GiB : Math.floor(8.95 * GiB),
    fetchImpl: async (url, options = {}) => {
      const path = new URL(url).pathname;
      if (options.method === "POST" && path === "/api/generate") {
        const body = JSON.parse(options.body);
        unloadRequests.push(body);
        runningModels = runningModels.filter(
          (loaded) =>
            normalizeForTest(loaded.name) !== normalizeForTest(body.model),
        );
        return { ok: true, arrayBuffer: async () => new ArrayBuffer(0) };
      }
      return {
        ok: true,
        json: async () => ({ models: runningModels }),
      };
    },
  });

  assert.equal(
    await guard.run({
      model: "persona:latest",
      role: "persona",
      operation: async () => {
        runningModels = [{ name: "persona:latest" }];
        return "persona-ready";
      },
    }),
    "persona-ready",
  );
  assert.equal(
    await guard.run({
      model: "deep:latest",
      role: "deep_planner",
      operation: async () => "deep-ready",
    }),
    "deep-ready",
  );
  assert.deepEqual(unloadRequests, [
    { model: "persona:latest", prompt: "", stream: false, keep_alive: 0 },
  ]);
  assert.deepEqual(runningModels, []);
});

test("single-model runtime releases DeepPlanner memory before starting Persona", async () => {
  let runningModels = [];
  let hostReads = 0;
  const unloadRequests = [];
  const guard = makeGuard({
    maxLoadedModels: 1,
    readFreeHostBytes: () => {
      hostReads += 1;
      if (hostReads === 1) return MIN_DEEP_START_FREE_HOST_BYTES;
      if (hostReads === 2) return 5 * GiB;
      return MIN_START_FREE_HOST_BYTES + 1;
    },
    fetchImpl: async (url, options = {}) => {
      const path = new URL(url).pathname;
      if (options.method === "POST" && path === "/api/generate") {
        const body = JSON.parse(options.body);
        unloadRequests.push(body);
        runningModels = runningModels.filter(
          (loaded) =>
            normalizeForTest(loaded.name) !== normalizeForTest(body.model),
        );
        return { ok: true, arrayBuffer: async () => new ArrayBuffer(0) };
      }
      return {
        ok: true,
        json: async () => ({ models: runningModels }),
      };
    },
  });

  await guard.run({
    model: "deep:latest",
    role: "deep_planner",
    operation: async () => {
      runningModels = [{ name: "deep:latest" }];
      return "deep-ready";
    },
  });
  assert.equal(
    await guard.run({
      model: "persona:latest",
      role: "persona",
      operation: async () => {
        runningModels = [{ name: "persona:latest" }];
        return "persona-ready";
      },
    }),
    "persona-ready",
  );
  assert.equal(hostReads, 3);
  assert.deepEqual(unloadRequests, [
    { model: "deep:latest", prompt: "", stream: false, keep_alive: 0 },
  ]);
  assert.deepEqual(runningModels, [{ name: "persona:latest" }]);
});

test("single-model runtime leaves models outside its own use untouched", async () => {
  let runningModels = [];
  const requests = [];
  const guard = makeGuard({
    maxLoadedModels: "1",
    readFreeHostBytes: () => Math.floor(8.95 * GiB),
    fetchImpl: async (url, options = {}) => {
      const path = new URL(url).pathname;
      requests.push({ method: options.method || "GET", path });
      if (path === "/api/ps") {
        return { ok: true, json: async () => ({ models: runningModels }) };
      }
      throw new Error("Unknown model must not be unloaded.");
    },
  });

  await assert.rejects(
    () => guard.assertCanStart({ model: "deep:latest", role: "deep_planner" }),
    (error) =>
      error.code === "MODEL_UNAVAILABLE" &&
      error.resourceReason === "host_memory_reserve",
  );
  runningModels = [{ name: "externally-loaded:latest" }];
  await assert.rejects(
    () => guard.assertCanStart({ model: "deep:latest", role: "deep_planner" }),
    (error) =>
      error.code === "MODEL_UNAVAILABLE" &&
      error.resourceReason === "host_memory_reserve",
  );
  assert.deepEqual(requests, [
    { method: "GET", path: "/api/ps" },
    { method: "GET", path: "/api/ps" },
  ]);
});

test("DeepPlanner fails closed if Ollama cannot unload the managed model", async () => {
  let runningModels = [];
  const guard = makeGuard({
    maxLoadedModels: 1,
    readFreeHostBytes: () => Math.floor(8.95 * GiB),
    fetchImpl: async (url, options = {}) => {
      if (new URL(url).pathname === "/api/ps") {
        return { ok: true, json: async () => ({ models: runningModels }) };
      }
      if (options.method === "POST") {
        return { ok: false, arrayBuffer: async () => new ArrayBuffer(0) };
      }
      throw new Error("Unexpected Ollama request.");
    },
  });
  await guard.run({
    model: "persona:latest",
    role: "persona",
    operation: async () => {
      runningModels = [{ name: "persona:latest" }];
    },
  });

  await assert.rejects(
    () =>
      guard.run({
        model: "deep:latest",
        role: "deep_planner",
        operation: async () => assert.fail("Inference must not start."),
      }),
    (error) =>
      error.code === "MODEL_UNAVAILABLE" &&
      error.resourceReason === "ollama_model_unload_http_error",
  );
});

function normalizeForTest(value) {
  return value.replace(/:latest$/u, "");
}

test("CPU-only mode keeps RAM reserves and does not sample GPU memory", async () => {
  let gpuReads = 0;
  const guard = makeGuard({
    gpuRequired: false,
    hostBytes: MIN_START_FREE_HOST_BYTES,
    readFreeGpuMiB: () => {
      gpuReads += 1;
      throw new Error("GPU should not be sampled in CPU-only mode.");
    },
  });
  await guard.assertCanStart({ model: "router:latest", role: "intent_router" });
  assert.equal(gpuReads, 0);
});

test("resource guard fails closed when Ollama process inventory is unavailable", async () => {
  const guard = makeGuard({
    fetchImpl: async () => ({ ok: false, json: async () => ({}) }),
  });
  await assert.rejects(
    () =>
      guard.assertCanStart({ model: "router:latest", role: "intent_router" }),
    (error) =>
      error.code === "MODEL_UNAVAILABLE" &&
      error.resourceReason === "ollama_inventory_http_error",
  );
});

test("guard serializes model calls and releases its slot after failure", async () => {
  const guard = makeGuard();
  let active = 0;
  let maxActive = 0;
  const operation = async () => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    await new Promise((resolve) => setTimeout(resolve, 5));
    active -= 1;
    return "done";
  };
  const results = await Promise.all([
    guard.run({ model: "router:latest", role: "intent_router", operation }),
    guard.run({ model: "persona:latest", role: "persona", operation }),
  ]);
  assert.deepEqual(results, ["done", "done"]);
  assert.equal(maxActive, 1);

  let availableHostBytes = MIN_START_FREE_HOST_BYTES - 1;
  const failing = makeGuard({
    readFreeHostBytes: () => availableHostBytes,
  });
  await assert.rejects(
    () =>
      failing.run({ model: "deep:latest", role: "deep_planner", operation }),
    (error) => error.code === "MODEL_UNAVAILABLE",
  );
  availableHostBytes = MIN_START_FREE_HOST_BYTES;
  assert.equal(
    await failing
      .run({
        model: "router:latest",
        role: "intent_router",
        operation: async () => "slot released",
      })
      .catch((error) => error.message),
    "slot released",
  );
});

test("production provider checks the model guard before sending inference", async () => {
  const guardCalls = [];
  const refusal = Object.assign(new Error("held by reserve"), {
    code: "MODEL_UNAVAILABLE",
  });
  const modelResourceGuard = {
    async run(options) {
      guardCalls.push({ model: options.model, role: options.role });
      throw refusal;
    },
    async *stream(options) {
      guardCalls.push({ model: options.model, role: options.role });
      throw refusal;
    },
  };
  const originalFetch = globalThis.fetch;
  let inferenceRequests = 0;
  globalThis.fetch = async () => {
    inferenceRequests += 1;
    throw new Error("Inference must not reach Ollama when reserve fails.");
  };

  try {
    const provider = new LiveModelProvider({
      ollamaBaseUrl: "http://127.0.0.1:11434",
      modelResourceGuard,
    });
    await assert.rejects(
      () => provider.classifyIntent({ message: "hello" }),
      (error) => error.code === "MODEL_UNAVAILABLE",
    );
    await assert.rejects(
      async () => {
        const iterator = provider.streamText({ messages: [] });
        await iterator.next();
      },
      (error) => error.code === "MODEL_UNAVAILABLE",
    );
    assert.deepEqual(guardCalls, [
      { model: "qwen3:1.7b", role: "intent_router" },
      { model: "scb10x/llama3.1-typhoon2-8b-instruct", role: "persona" },
    ]);
    assert.equal(inferenceRequests, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
