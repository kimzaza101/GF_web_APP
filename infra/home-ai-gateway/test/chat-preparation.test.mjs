import assert from "node:assert/strict";
import test from "node:test";
import { createChatPreparation } from "../src/rev4/chat-preparation.mjs";

test("audio startup prepares a fixed local sample before model loads and publishes no System audio", async () => {
  const calls = [];
  const preparation = createChatPreparation({
    config: { audioEnabled: true, vectorMemoryEnabled: true },
    modelResourceGuard: {},
    speechProvider: {
      synthesizeSentence: async ({ text, index }) =>
        calls.push({ text, index }),
    },
    modelProvider: {
      embed: async () => calls.push("embedding"),
      preloadPersona: async () => calls.push("persona"),
    },
  });
  await preparation.prepare();
  assert.deepEqual(calls, [
    { text: "พร้อมค่ะ", index: 0 },
    "embedding",
    "persona",
  ]);
  assert.deepEqual(preparation.snapshot(), {
    state: "ready",
    reason: null,
    speech: "ready",
  });
});

test("audio preparation failure keeps text available and is reported separately", async () => {
  let personaCalls = 0;
  const preparation = createChatPreparation({
    config: { audioEnabled: true },
    modelResourceGuard: {},
    speechProvider: {
      synthesizeSentence: async () => {
        throw new Error("private speech provider details");
      },
    },
    modelProvider: { preloadPersona: async () => personaCalls++ },
  });
  await preparation.prepare();
  assert.equal(personaCalls, 1);
  assert.deepEqual(preparation.snapshot(), {
    state: "ready",
    reason: null,
    speech: "deferred",
  });
});

test("startup preparation shares one operation and loads embedding before Persona", async () => {
  const calls = [];
  const preparation = createChatPreparation({
    config: { vectorMemoryEnabled: true, personaKeepAlive: "30m" },
    modelResourceGuard: {},
    modelProvider: {
      embed: async (input) => calls.push(input),
      preloadPersona: async () => calls.push("persona"),
    },
  });
  const pending = preparation.prepare();
  assert.deepEqual(preparation.snapshot(), {
    state: "preparing",
    reason: null,
    speech: "disabled",
  });
  assert.equal(preparation.prepare(), pending);
  await pending;
  assert.deepEqual(calls, [{ text: "ready", purpose: "query" }, "persona"]);
  assert.deepEqual(preparation.snapshot(), {
    state: "ready",
    reason: null,
    speech: "disabled",
  });
});

test("startup preparation retries only transient reserves without weakening the guard", async () => {
  let calls = 0;
  const waits = [];
  const preparation = createChatPreparation({
    config: {},
    modelResourceGuard: { singleModelRuntime: true },
    modelProvider: {
      preloadPersona: async () => {
        calls++;
        throw Object.assign(new Error("private provider details"), {
          resourceReason: "host_memory_reserve",
        });
      },
    },
    wait: async (ms) => waits.push(ms),
  });
  await assert.rejects(preparation.prepare());
  assert.equal(calls, 3);
  assert.deepEqual(waits, [2000, 4000]);
  assert.deepEqual(preparation.snapshot(), {
    state: "deferred",
    reason: "host_memory_reserve",
    speech: "disabled",
  });
});

test("optional embedding failure does not prevent chat and provider errors stay private", async () => {
  let calls = 0;
  const preparation = createChatPreparation({
    config: { vectorMemoryEnabled: true },
    modelResourceGuard: {},
    modelProvider: {
      embed: async () => {
        throw new Error("private embedding error");
      },
      preloadPersona: async () => {
        calls++;
        throw new Error("private Persona error");
      },
    },
  });
  await assert.rejects(preparation.prepare());
  assert.equal(calls, 1);
  assert.deepEqual(preparation.snapshot(), {
    state: "deferred",
    reason: "model_unavailable",
    speech: "disabled",
  });
});

test("disabled keep-alive and cancelled startup never prepare an extra model", async () => {
  let calls = 0;
  const modelProvider = {
    preloadPersona: async () => calls++,
    embed: async () => calls++,
  };
  const disabled = createChatPreparation({
    config: { personaKeepAlive: "0" },
    modelProvider,
    modelResourceGuard: {},
  });
  await disabled.prepare();
  assert.equal(calls, 0);
  assert.deepEqual(disabled.snapshot(), {
    state: "disabled",
    reason: null,
    speech: "disabled",
  });
  const controller = new AbortController();
  const cancelled = createChatPreparation({
    config: { vectorMemoryEnabled: true },
    modelResourceGuard: {},
    modelProvider: {
      ...modelProvider,
      embed: async () => {
        controller.abort();
        throw controller.signal.reason;
      },
    },
  });
  await assert.rejects(cancelled.prepare({ signal: controller.signal }));
  assert.equal(calls, 0);
  assert.deepEqual(cancelled.snapshot(), {
    state: "deferred",
    reason: "cancelled",
    speech: "disabled",
  });
});
