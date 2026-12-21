import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import {
  generateRelayKeyPair,
  RELAY_HPKE_SUITE,
} from "../apps/client/src/app/core/relay-crypto.mjs";
import {
  RELAY_FAST_START_WINDOW_MS,
  relayStatusPollDelayMs,
} from "../apps/client/src/app/core/relay-poll-policy.mjs";

const sourcePath = path.resolve(
  "apps/client/src/app/core/relay-network.service.ts",
);
const sourceUrl = pathToFileURL(sourcePath).href;
const moduleUrl = (source) =>
  `data:text/javascript,${encodeURIComponent(source)}`;
const injectionKey = Symbol.for("w05-relay-test-injections");
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === sourceUrl) {
      const mocks = {
        "@angular/core":
          "export const Injectable = () => value => value; export function inject(token) { return globalThis[Symbol.for('w05-relay-test-injections')][typeof token === 'symbol' ? Symbol.keyFor(token) : token.name]; }",
        "./auth.service": "export class AuthService {}",
        "./runtime-config":
          "export const RUNTIME_CONFIG = Symbol.for('RuntimeConfig');",
        "./native-secure-storage":
          "export const isNativePlatform = false; export async function getSecureItem() { return null; } export async function initializeNativeSecureStorage() {} export async function removeSecureItem() {} export async function setSecureItem() {}",
      };
      if (mocks[specifier])
        return { url: moduleUrl(mocks[specifier]), shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === sourceUrl) {
      const source = ts.transpileModule(fs.readFileSync(sourcePath, "utf8"), {
        compilerOptions: {
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.ESNext,
          experimentalDecorators: true,
        },
      }).outputText;
      return { format: "module", source, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});
const { RelayNetworkService } = await import(sourceUrl);
hooks.deregister();

test("relay receipt polling uses fast-start delays then bounded backoff", () => {
  assert.equal(RELAY_FAST_START_WINDOW_MS, 3000);
  assert.deepEqual(
    [
      relayStatusPollDelayMs({ attempt: 0, elapsedMs: 0, normalAttempt: 0 }),
      relayStatusPollDelayMs({ attempt: 1, elapsedMs: 150, normalAttempt: 0 }),
      relayStatusPollDelayMs({ attempt: 2, elapsedMs: 400, normalAttempt: 0 }),
      relayStatusPollDelayMs({ attempt: 3, elapsedMs: 1200, normalAttempt: 0 }),
      relayStatusPollDelayMs({ attempt: 4, elapsedMs: 3000, normalAttempt: 0 }),
      relayStatusPollDelayMs({ attempt: 5, elapsedMs: 5000, normalAttempt: 1 }),
      relayStatusPollDelayMs({ attempt: 6, elapsedMs: 9000, normalAttempt: 2 }),
      relayStatusPollDelayMs({
        attempt: 7,
        elapsedMs: 15000,
        normalAttempt: 3,
      }),
    ],
    [150, 250, 400, 400, 1000, 2000, 4000, 6000],
  );
  assert.throws(
    () =>
      relayStatusPollDelayMs({ attempt: -1, elapsedMs: 0, normalAttempt: 0 }),
    /inputs are invalid/u,
  );
});

async function fixture(t) {
  const ownerId = crypto.randomUUID();
  const deviceId = crypto.randomUUID();
  const pc = await generateRelayKeyPair();
  const client = await generateRelayKeyPair();
  globalThis[injectionKey] = {
    RuntimeConfig: { apiBaseUrl: "https://relay-fixture.invalid" },
    AuthService: {
      getVerifiedUser: async () => ({ id: ownerId }),
      getAccessToken: async () => "fixture-auth-token",
    },
  };
  const service = new RelayNetworkService();
  service.getRegisteredKey = async () => ({
    ownerId,
    deviceId,
    keyId: "fixture-client",
    ...client,
  });
  const pcKey = {
    version: 1,
    deviceId: crypto.randomUUID(),
    keyId: "fixture-pc",
    publicKey: pc.publicKey,
    suite: RELAY_HPKE_SUITE,
  };
  service.loadPcKey = async () => pcKey;
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
    delete globalThis[injectionKey];
  });
  return { service, deviceId, pcKey };
}

test("offline relay requests preserve authentication and resume verification online", async (t) => {
  const { service, deviceId } = await fixture(t);
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const connection = { onLine: false };
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: connection,
  });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, "navigator", descriptor);
    else delete globalThis.navigator;
  });
  let verifications = 0;
  const verification = new Error("controlled online verification");
  globalThis[injectionKey].AuthService.getVerifiedUser = async () => {
    verifications += 1;
    throw verification;
  };
  await assert.rejects(
    service.requestSystem(deviceId, "paired", "/conversations"),
    /ออฟไลน์/u,
  );
  assert.equal(verifications, 0);
  connection.onLine = true;
  await assert.rejects(
    service.requestSystem(deviceId, "paired", "/conversations"),
    (error) => error === verification,
  );
  assert.equal(verifications, 1);
});

test("relay abort after queue commit before receipt cancels the generated job", async (t) => {
  const { service, deviceId } = await fixture(t);
  const controller = new AbortController();
  const jobs = new Map();
  const calls = [];
  service.waitForSystemResponse = async () => {
    throw new Error("Polling must not begin after abort.");
  };
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), method: init.method });
    if (init.method === "POST") {
      const queued = JSON.parse(init.body);
      jobs.set(queued.requestId, "queued");
      controller.abort();
      throw new DOMException("receipt interrupted", "AbortError");
    }
    assert.equal(init.method, "DELETE");
    assert.equal(init.signal.aborted, false);
    const requestId = new URL(url).searchParams.get("requestId");
    assert.equal(jobs.get(requestId), "queued");
    jobs.set(requestId, "cancelled");
    return Response.json({ requestId, status: "cancelled" });
  };
  await assert.rejects(
    service.requestSystem(deviceId, "fixture-system-token", "/conversations", {
      method: "POST",
      body: "{}",
      signal: controller.signal,
    }),
    { name: "AbortError" },
  );
  assert.deepEqual(
    calls.map((call) => call.method),
    ["POST", "DELETE"],
  );
  assert.deepEqual([...jobs.values()], ["cancelled"]);
});

test("relay late queue receipt after abort is cancelled before polling", async (t) => {
  const { service, deviceId } = await fixture(t);
  const controller = new AbortController();
  const methods = [];
  let polls = 0;
  service.waitForSystemResponse = async () => {
    polls += 1;
    return Response.json({});
  };
  globalThis.fetch = async (url, init) => {
    methods.push(init.method);
    if (init.method === "POST") {
      const { requestId } = JSON.parse(init.body);
      controller.abort();
      return Response.json({ requestId, status: "queued" });
    }
    return Response.json({
      requestId: new URL(url).searchParams.get("requestId"),
      status: "cancelled",
    });
  };
  await assert.rejects(
    service.requestSystem(deviceId, null, "/health", {
      signal: controller.signal,
    }),
    { name: "AbortError" },
  );
  assert.deepEqual(methods, ["POST", "DELETE"]);
  assert.equal(polls, 0);
});

test("relay abort preserves AbortError when bounded cancellation cleanup fails", async (t) => {
  const { service, deviceId } = await fixture(t);
  const controller = new AbortController();
  let deletes = 0;
  globalThis.fetch = async (_url, init) => {
    if (init.method === "POST") {
      controller.abort();
      throw new DOMException("interrupted", "AbortError");
    }
    deletes += 1;
    assert.ok(init.signal instanceof AbortSignal);
    assert.equal(init.signal.aborted, false);
    throw new Error("fixture relay offline");
  };
  await assert.rejects(
    service.requestSystem(deviceId, null, "/health", {
      signal: controller.signal,
    }),
    { name: "AbortError" },
  );
  assert.equal(deletes, 1);
});

test("relay abort before submission creates no job", async (t) => {
  const { service, deviceId } = await fixture(t);
  const controller = new AbortController();
  controller.abort();
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    throw new Error("unexpected request");
  };
  await assert.rejects(
    service.requestSystem(deviceId, null, "/health", {
      signal: controller.signal,
    }),
    { name: "AbortError" },
  );
  assert.equal(calls, 0);
});

test("relay PC key fetch receives cancellation and submits no job", async (t) => {
  const { service, deviceId } = await fixture(t);
  const controller = new AbortController();
  service.loadPcKey = RelayNetworkService.prototype.loadPcKey;
  const paths = [];
  globalThis.fetch = async (url, init) => {
    paths.push(new URL(url).pathname);
    assert.ok(init.signal instanceof AbortSignal);
    assert.equal(init.signal.aborted, false);
    controller.abort();
    assert.equal(init.signal.aborted, true);
    throw new DOMException("interrupted", "AbortError");
  };
  await assert.rejects(
    service.requestSystem(deviceId, null, "/health", {
      signal: controller.signal,
    }),
    { name: "AbortError" },
  );
  assert.deepEqual(paths, ["/api/relay/pc-key"]);
});

test("relay successful queue submits once and preserves response", async (t) => {
  const { service, deviceId } = await fixture(t);
  let posts = 0;
  let observedRequestId;
  globalThis.fetch = async (_url, init) => {
    assert.equal(init.method, "POST");
    posts += 1;
    observedRequestId = JSON.parse(init.body).requestId;
    return Response.json({ requestId: observedRequestId, status: "queued" });
  };
  service.waitForSystemResponse = async (args) => {
    assert.equal(args.requestId, observedRequestId);
    return Response.json({ fixture: "completed" });
  };
  const result = await service.requestSystem(deviceId, null, "/health");
  assert.equal(posts, 1);
  assert.deepEqual(await result.json(), { fixture: "completed" });
});

test("relay transport deadline rejects a hung fetch", async (t) => {
  const { service } = await fixture(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let observedSignal;
  globalThis.fetch = async (_url, init) => {
    observedSignal = init.signal;
    return new Promise(() => {});
  };
  const operation = service.sendJson(
    "/api/relay/client-keys",
    "fixture-token",
    {
      method: "POST",
      body: "{}",
    },
  );
  const rejected = assert.rejects(operation, {
    name: "RelayTransportTimeoutError",
  });
  t.mock.timers.tick(30_000);
  await rejected;
  assert.equal(observedSignal.aborted, true);
});

test("relay transport deadline also covers a hung response body", async (t) => {
  const { service } = await fixture(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => new Promise(() => {}),
  });
  const operation = service.sendJson("/api/relay/jobs", "fixture-token", {
    method: "GET",
  });
  const rejected = assert.rejects(operation, {
    name: "RelayTransportTimeoutError",
  });
  await Promise.resolve();
  t.mock.timers.tick(30_000);
  await rejected;
});

test("relay System request deadline cancels a queued job that never finishes", async (t) => {
  const { service, deviceId } = await fixture(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const methods = [];
  let queuedRequestId;
  let notifyPolling;
  const polling = new Promise((resolve) => {
    notifyPolling = resolve;
  });
  globalThis.fetch = async (url, init) => {
    methods.push(init.method);
    if (init.method === "POST") {
      queuedRequestId = JSON.parse(init.body).requestId;
      return Response.json({ requestId: queuedRequestId, status: "queued" });
    }
    assert.equal(init.method, "DELETE");
    assert.equal(new URL(url).searchParams.get("requestId"), queuedRequestId);
    return Response.json({ requestId: queuedRequestId, status: "cancelled" });
  };
  service.waitForSystemResponse = async ({ signal }) => {
    notifyPolling();
    return new Promise((_, reject) => {
      const fail = () => reject(signal.reason);
      if (signal.aborted) fail();
      else signal.addEventListener("abort", fail, { once: true });
    });
  };

  const operation = service.requestSystem(deviceId, null, "/conversations");
  const rejected = assert.rejects(operation, {
    name: "RelayTransportTimeoutError",
  });
  await polling;
  t.mock.timers.tick(30_000);
  await rejected;
  assert.deepEqual(methods, ["POST", "DELETE"]);
});

test("relay speech waits beyond 30s but still cancels at its bounded deadline", async (t) => {
  const { service, deviceId } = await fixture(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let notifyPolling;
  const polling = new Promise((resolve) => {
    notifyPolling = resolve;
  });
  const methods = [];
  globalThis.fetch = async (_url, init) => {
    methods.push(init.method);
    const requestId =
      init.method === "POST"
        ? JSON.parse(init.body).requestId
        : "cancelled-fixture";
    return Response.json({
      requestId,
      status: init.method === "POST" ? "queued" : "cancelled",
    });
  };
  let requestSignal;
  service.waitForSystemResponse = async ({ signal }) => {
    requestSignal = signal;
    notifyPolling();
    return new Promise((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), {
        once: true,
      });
    });
  };
  const operation = service.requestSystem(
    deviceId,
    "paired",
    "/audio/synthesize",
    {
      method: "POST",
      body: "{}",
    },
  );
  const rejected = assert.rejects(operation, {
    name: "RelayTransportTimeoutError",
    message: "Relay ติดต่อไม่สำเร็จภายใน 300 วินาที โปรดลองใหม่",
  });
  await polling;
  t.mock.timers.tick(30_000);
  assert.equal(requestSignal.aborted, false);
  t.mock.timers.tick(269_999);
  assert.equal(requestSignal.aborted, false);
  t.mock.timers.tick(1);
  await rejected;
  assert.deepEqual(methods, ["POST", "DELETE"]);
});

test("relay speech still honours caller cancellation before its longer deadline", async (t) => {
  const { service, deviceId } = await fixture(t);
  const controller = new AbortController();
  let notifyPolling;
  const polling = new Promise((resolve) => {
    notifyPolling = resolve;
  });
  const methods = [];
  globalThis.fetch = async (_url, init) => {
    methods.push(init.method);
    return Response.json({
      requestId:
        init.method === "POST" ? JSON.parse(init.body).requestId : "cancelled",
      status: "queued",
    });
  };
  service.waitForSystemResponse = async ({ signal }) => {
    notifyPolling();
    return new Promise((_, reject) =>
      signal.addEventListener("abort", () => reject(signal.reason), {
        once: true,
      }),
    );
  };
  const operation = service.requestSystem(
    deviceId,
    "paired",
    "/audio/synthesize",
    {
      method: "POST",
      body: "{}",
      signal: controller.signal,
    },
  );
  const rejected = assert.rejects(operation, { name: "AbortError" });
  await polling;
  controller.abort();
  await rejected;
  assert.deepEqual(methods, ["POST", "DELETE"]);
});

test("relay timed out queue acknowledgement cancels a committed job", async (t) => {
  const { service, deviceId } = await fixture(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const methods = [];
  let committed;
  let notifyQueued;
  const queued = new Promise((resolve) => {
    notifyQueued = resolve;
  });
  globalThis.fetch = async (url, init) => {
    methods.push(init.method);
    if (init.method === "POST") {
      committed = JSON.parse(init.body).requestId;
      notifyQueued();
      return new Promise(() => {});
    }
    assert.equal(new URL(url).searchParams.get("requestId"), committed);
    return Response.json({ requestId: committed, status: "cancelled" });
  };
  const operation = service.requestSystem(deviceId, null, "/conversations", {
    method: "POST",
    body: "{}",
  });
  const rejected = assert.rejects(operation, {
    name: "RelayTransportTimeoutError",
  });
  await queued;
  t.mock.timers.tick(30_000);
  await rejected;
  assert.deepEqual(methods, ["POST", "DELETE"]);
});

test("relay timed out shared key registration can be retried", async (t) => {
  const { service, deviceId } = await fixture(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  service.getRegisteredKey = RelayNetworkService.prototype.getRegisteredKey;
  let posts = 0;
  let notifyPosted;
  const posted = new Promise((resolve) => {
    notifyPosted = resolve;
  });
  globalThis.fetch = async () => {
    posts += 1;
    if (posts === 1) {
      notifyPosted();
      return new Promise(() => {});
    }
    return Response.json({ registered: true });
  };
  const operation = service.getRegisteredKey(
    crypto.randomUUID(),
    deviceId,
    "fixture-token",
  );
  const rejected = assert.rejects(operation, {
    name: "RelayTransportTimeoutError",
  });
  await posted;
  t.mock.timers.tick(30_000);
  await rejected;
  assert.equal(service.registrations.size, 0);
  const key = service.browserKey;
  const restored = await service.getRegisteredKey(
    key.ownerId,
    deviceId,
    "fixture-token",
  );
  assert.equal(restored.keyId, key.keyId);
  assert.equal(posts, 2);
});
