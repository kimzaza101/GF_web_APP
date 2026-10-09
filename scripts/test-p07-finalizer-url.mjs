import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const sourcePath = new URL(
  "../infra/node-red/flows/p07-queue-worker-function.js",
  import.meta.url,
);
const flowPath = new URL(
  "../infra/node-red/flows/p07-supabase-queue-worker.json",
  import.meta.url,
);
const source = (await readFile(sourcePath, "utf8"))
  .replace(/\r\n/g, "\n")
  .trimEnd();
const flow = JSON.parse(await readFile(flowPath, "utf8"));
const functionNode = flow.find(
  (node) =>
    node.type === "function" && node.name === "Queue → loopback Gateway",
);

assert.ok(functionNode, "P07 worker Function node exists");

test("embedded Node-RED flow stays synchronized with its source template", () => {
  assert.equal(functionNode.func.replace(/\r\n/g, "\n").trimEnd(), source);
});

async function runWorker(finalizerUrl) {
  const statuses = [];
  let resolveDone;
  const done = new Promise((resolve) => {
    resolveDone = resolve;
  });
  const values = new Map();
  const env = {
    get(name) {
      const config = {
        SUPABASE_URL: "https://project.supabase.co",
        SUPABASE_PUBLISHABLE_KEY: "test-publishable-key",
        SUPABASE_WORKER_EMAIL: "worker@example.invalid",
        SUPABASE_WORKER_PASSWORD: "test-password",
        GATEWAY_TOKEN: "test-gateway-token",
      };
      if (name === "API_FINALIZER_URL") return finalizerUrl;
      return config[name];
    },
  };
  const globals = {
    get(name) {
      return {
        fetch: async () => {
          throw new Error("network disabled in URL validation test");
        },
        AbortSignal,
        Buffer,
        URL,
      }[name];
    },
  };
  const flowContext = {
    get(key) {
      return values.get(key);
    },
    set(key, value) {
      values.set(key, value);
    },
  };
  const node = {
    status(value) {
      statuses.push(value.text);
    },
    send() {},
    log() {},
    done: resolveDone,
  };

  const execute = vm.runInNewContext(
    `(function (env, global, flow, node) {\n${source}\n})`,
    {
      AbortSignal,
      Buffer,
      URL,
      Date,
      Math,
      Number,
      JSON,
      Promise,
      setTimeout,
      clearTimeout,
    },
  );
  execute(env, globals, flowContext, node);
  if (values.get("queueCycleBusy") === true) {
    await Promise.race([
      done,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("worker did not settle")), 1000),
      ),
    ]);
  }
  return statuses;
}

test("rejects plain HTTP for non-loopback finalizers", async () => {
  const statuses = await runWorker(
    "http://relay.example.invalid/internal/ai-runs/finalize",
  );
  assert.deepEqual(statuses, ["invalid API finalizer URL"]);
});

test("rejects finalizer URLs with a different path, query, or credentials", async (t) => {
  for (const url of [
    "https://relay.example.invalid/other",
    "https://relay.example.invalid/internal/ai-runs/finalize?next=https://attacker.invalid",
    "https://token@relay.example.invalid/internal/ai-runs/finalize",
  ]) {
    await t.test(url, async () => {
      const statuses = await runWorker(url);
      assert.deepEqual(statuses, ["invalid API finalizer URL"]);
    });
  }
});

test("accepts HTTPS remote finalizer and only loopback HTTP", async () => {
  const remoteStatuses = await runWorker(
    "https://relay.example.invalid/internal/ai-runs/finalize",
  );
  assert.deepEqual(remoteStatuses, ["worker request failed; retrying"]);

  const loopbackStatuses = await runWorker(
    "http://127.0.0.1:3003/internal/ai-runs/finalize",
  );
  assert.deepEqual(loopbackStatuses, ["worker request failed; retrying"]);
});
