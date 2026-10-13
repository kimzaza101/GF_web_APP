import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
} from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import test from "node:test";

import {
  LocalSystemSupervisor,
  createSupervisorStopControlServer,
  createPersistentLifecycleLogger,
  isLoopbackPortAvailable,
  probeLocalSystemServices,
  requestSupervisorStop,
  resolveSupervisorConfig,
} from "./local-system-supervisor.mjs";
import { loadConfig as loadGatewayConfig } from "../infra/home-ai-gateway/src/config.mjs";

const rootDir = "D:\\GF_web_APP";
const dbPath = "D:\\GF_web_APP\\.cache\\test-dbs\\supervisor-test.sqlite";
const token = "supervisor-test-token-0123456789abcdef";
const checkedAt = "2026-10-10T12:00:00.000Z";
const packageConfiguration = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
);

test("supervisor and task installer npm entrypoints are wired to the protected runtime", () => {
  assert.equal(
    packageConfiguration.scripts["system:supervise"],
    "node --env-file-if-exists=apps/api/.env scripts/local-system-supervisor.mjs",
  );
  assert.equal(
    packageConfiguration.scripts["system:supervise-task"],
    "powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File scripts/manage-local-system-supervisor-task.ps1",
  );
});

test("persistent supervisor logs contain only bounded lifecycle metadata", () => {
  const tempParent = path.join(rootDir, ".cache", "tmp");
  mkdirSync(tempParent, { recursive: true });
  const testRoot = mkdtempSync(path.join(tempParent, "supervisor-log-test-"));
  const dataRoot = path.join(testRoot, ".local-data");
  const logDirectory = path.join(dataRoot, "logs");
  mkdirSync(dataRoot);
  const output = [];

  try {
    const logger = createPersistentLifecycleLogger(testRoot, {
      maxBytes: 160,
      stdout: { write: (line) => output.push(line) },
      now: () => new Date("2026-10-11T00:00:00.000Z"),
    });
    for (let index = 0; index < 8; index += 1) {
      logger("health-check", "api", "unreachable");
    }
    assert.equal(output.length, 8);
    const names = readdirSync(logDirectory).sort();
    assert.deepEqual(names, [
      "supervisor-lifecycle.jsonl",
      "supervisor-lifecycle.jsonl.1",
      "supervisor-lifecycle.jsonl.2",
    ]);
    for (const name of names) {
      const filePath = path.join(logDirectory, name);
      const contents = readFileSync(filePath, "utf8").trim().split("\n");
      assert.ok(statSync(filePath).size <= 160);
      for (const line of contents) {
        const entry = JSON.parse(line);
        assert.deepEqual(Object.keys(entry).sort(), [
          "at",
          "event",
          "service",
          "state",
        ]);
        assert.equal(entry.event, "health-check");
        assert.equal(entry.service, "api");
        assert.equal(entry.state, "unreachable");
      }
    }
    assert.throws(
      () => logger("started", "api", "user prompt must never be logged"),
      /lifecycle log entry is invalid/u,
    );
    assert.equal(output.length, 8);
  } finally {
    rmSync(testRoot, { recursive: true, force: true });
  }
});

function response(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function apiHealth() {
  return { status: "ok", service: "api", timestamp: checkedAt };
}

function apiReady() {
  return {
    status: "ready",
    service: "api",
    checks: { localDatabase: "ok" },
    timestamp: checkedAt,
  };
}

function gatewayHealth(status = "ok", ollamaOk = true) {
  return {
    status,
    gateway: { uptime_seconds: 1 },
    ollama: { ok: ollamaOk },
  };
}

function ttsHealth(status = "ok", f5Available = true) {
  return {
    status,
    engines: {
      f5_thai: { available: f5Available, device: "cuda" },
      vachana: { available: false, device: "cpu" },
    },
  };
}

function f5WarmHealth(modelLoaded = false) {
  return {
    status: "ready",
    device: "cuda",
    gpu: "RTX Test",
    model_loaded: modelLoaded,
  };
}

function fakeChild() {
  const child = new EventEmitter();
  child.exitCode = null;
  child.signalCode = null;
  child.kills = [];
  child.kill = (signal) => {
    child.kills.push(signal);
    child.signalCode = signal;
    child.emit("exit", null, signal);
    return true;
  };
  return child;
}

function configEnv(overrides = {}) {
  return {
    SYSTEM_SUPERVISOR_DB_PATH: dbPath,
    SYSTEM_SUPERVISOR_GATEWAY_TOKEN: token,
    ...overrides,
  };
}

function supervisorOptions(overrides = {}) {
  return {
    rootDir,
    config: resolveSupervisorConfig(configEnv(), rootDir),
    sleepImpl: async () => {},
    log: () => {},
    ...overrides,
  };
}

test("supervisor configuration requires an explicit same-volume DB path and private token", () => {
  assert.throws(
    () => resolveSupervisorConfig({}, rootDir),
    /SYSTEM_SUPERVISOR_DB_PATH/,
  );
  assert.throws(
    () =>
      resolveSupervisorConfig(
        configEnv({ SYSTEM_SUPERVISOR_GATEWAY_TOKEN: "short" }),
        rootDir,
      ),
    /SYSTEM_SUPERVISOR_GATEWAY_TOKEN/,
  );
  assert.throws(
    () =>
      resolveSupervisorConfig(
        configEnv({ SYSTEM_SUPERVISOR_SYSTEM_TOKEN: "too-short" }),
        rootDir,
      ),
    /SYSTEM_SUPERVISOR_SYSTEM_TOKEN/,
  );
  assert.throws(
    () =>
      resolveSupervisorConfig(
        configEnv({ SYSTEM_SUPERVISOR_DB_PATH: "C:\\private\\live.db" }),
        rootDir,
      ),
    /workspace volume/,
  );

  const config = resolveSupervisorConfig(configEnv(), rootDir);
  assert.equal(config.dbPath, dbPath);
  assert.equal(config.apiPort, 3001);
  assert.equal(config.gatewayPort, 3002);
  assert.equal(config.controlPort, 3003);
  assert.equal(config.gatewayToken, token);
  assert.ok(config.systemInternalToken.length >= 32);
  assert.notEqual(config.systemInternalToken, config.gatewayToken);
});

test("supervisor accepts distinct validated loopback ports for isolated runs", () => {
  const config = resolveSupervisorConfig(
    configEnv({
      SYSTEM_SUPERVISOR_API_PORT: "3101",
      SYSTEM_SUPERVISOR_GATEWAY_PORT: "3102",
      SYSTEM_SUPERVISOR_CONTROL_PORT: "3103",
    }),
    rootDir,
  );
  assert.equal(config.apiPort, 3101);
  assert.equal(config.gatewayPort, 3102);
  assert.equal(config.controlPort, 3103);

  for (const [name, value] of [
    ["SYSTEM_SUPERVISOR_API_PORT", "abc"],
    ["SYSTEM_SUPERVISOR_API_PORT", "80"],
    ["SYSTEM_SUPERVISOR_GATEWAY_PORT", "65536"],
  ]) {
    assert.throws(
      () => resolveSupervisorConfig(configEnv({ [name]: value }), rootDir),
      /loopback TCP port|1024 and 65535/,
    );
  }
  assert.throws(
    () =>
      resolveSupervisorConfig(
        configEnv({
          SYSTEM_SUPERVISOR_API_PORT: "3101",
          SYSTEM_SUPERVISOR_GATEWAY_PORT: "3101",
        }),
        rootDir,
      ),
    /must be different/,
  );
  assert.throws(
    () =>
      resolveSupervisorConfig(
        configEnv({ SYSTEM_SUPERVISOR_CONTROL_PORT: "3001" }),
        rootDir,
      ),
    /ports must be unique/,
  );
});

test("Gateway config accepts a SystemPort URL and separate service token", () => {
  const config = loadGatewayConfig({
    GATEWAY_TOKEN: token,
    SYSTEM_BASE_URL: "http://127.0.0.1:3001",
    SYSTEM_INTERNAL_TOKEN: "system-port-test-token-0123456789abcdef",
    AI_CORE_CONTEXT_LIMIT: "8192",
    OLLAMA_NUM_CTX: "16384",
  });

  assert.equal(config.systemBaseUrl, "http://127.0.0.1:3001");
  assert.equal(
    config.systemServiceToken,
    "system-port-test-token-0123456789abcdef",
  );
  assert.notEqual(config.systemServiceToken, config.gatewayToken);
  assert.equal(config.numCtx, 8192);
});

test("supervisor health probes contact only loopback and validate API readiness and Gateway liveness", async () => {
  const requested = [];
  const status = await probeLocalSystemServices({
    fetchImpl: async (url, options) => {
      requested.push({ url: new URL(url).href, options });
      const parsed = new URL(url);
      if (parsed.port === "3001" && parsed.pathname === "/health") {
        return response(apiHealth());
      }
      if (parsed.port === "3001" && parsed.pathname === "/ready") {
        return response(apiReady());
      }
      if (parsed.port === "3002" && parsed.pathname === "/health") {
        return response(gatewayHealth("degraded", false), 503);
      }
      throw new Error("unexpected probe");
    },
  });

  assert.deepEqual(status, {
    api: { state: "ready" },
    nodeGateway: { state: "degraded" },
  });
  assert.ok(requested.every(({ url }) => url.startsWith("http://127.0.0.1:")));
  assert.ok(requested.every(({ options }) => options.method === "GET"));
  assert.ok(requested.every(({ options }) => options.redirect === "error"));
  assert.ok(
    requested.every(
      ({ options }) => options.headers.accept === "application/json",
    ),
  );
});

test("supervisor cancels health response bodies that exceed its streaming byte limit", async () => {
  let canceledBodies = 0;
  const makeOversizedResponse = () =>
    new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(8 * 1024));
          controller.enqueue(new Uint8Array(8 * 1024));
          controller.enqueue(new Uint8Array(1));
        },
        cancel() {
          canceledBodies += 1;
        },
      }),
    );
  const status = await probeLocalSystemServices({
    fetchImpl: async () => makeOversizedResponse(),
  });

  assert.deepEqual(status, {
    api: { state: "occupied" },
    nodeGateway: { state: "occupied" },
  });
  assert.equal(canceledBodies, 2);
});

test("loopback port guard distinguishes a free port from an active listener", async () => {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const activePort = server.address().port;
  assert.equal(await isLoopbackPortAvailable(activePort), false);
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  assert.equal(await isLoopbackPortAvailable(activePort), true);
});

test("Supervisor stop endpoint is loopback-authenticated and refuses unowned services", async () => {
  const reservation = createServer();
  await new Promise((resolve, reject) => {
    reservation.once("error", reject);
    reservation.listen(0, "127.0.0.1", resolve);
  });
  const port = reservation.address().port;
  await new Promise((resolve, reject) => {
    reservation.close((error) => (error ? reject(error) : resolve()));
  });

  let stopCalls = 0;
  let mayStop = false;
  const endpoint = await createSupervisorStopControlServer({
    port,
    gatewayToken: token,
    canStop: () => mayStop,
    onStop: () => {
      stopCalls += 1;
    },
  });
  try {
    const unauthorized = await fetch(`http://127.0.0.1:${port}/internal/stop`, {
      method: "POST",
      headers: { authorization: "Bearer incorrect-local-token" },
    });
    assert.equal(unauthorized.status, 401);
    assert.deepEqual(await unauthorized.json(), { error: "unauthorized" });

    await assert.rejects(
      requestSupervisorStop({
        gatewayToken: token,
        controlPort: port,
        ports: [],
      }),
      /supervisor_does_not_own_all_services/,
    );
    assert.equal(stopCalls, 0);

    mayStop = true;
    const result = await requestSupervisorStop({
      gatewayToken: token,
      controlPort: port,
      ports: [3101, 3102],
      portIsAvailableImpl: async () => true,
    });
    assert.deepEqual(result, { stopped: true, ports: [3101, 3102] });
    assert.equal(stopCalls, 1);
  } finally {
    await endpoint.close();
  }
});

test("supervisor reuses external services and leaves them untouched on stop", async () => {
  const spawned = [];
  let gatewayStarted = false;
  let logs = 0;
  const supervisor = new LocalSystemSupervisor(
    supervisorOptions({
      fetchImpl: async (url) => {
        const parsed = new URL(url);
        if (parsed.port === "3001" && parsed.pathname === "/health")
          return response(apiHealth());
        if (parsed.port === "3001" && parsed.pathname === "/ready")
          return response(apiReady());
        if (parsed.port === "3002" && gatewayStarted)
          return response(gatewayHealth());
        if (parsed.port === "3002") throw new Error("gateway offline");
        throw new Error("unexpected probe");
      },
      portIsAvailableImpl: async () => true,
      spawnImpl: (executable, args, options) => {
        spawned.push([executable, args, options]);
        gatewayStarted = true;
        return fakeChild();
      },
      log: () => {
        logs += 1;
      },
    }),
  );

  const status = await supervisor.start();
  await supervisor.stop();

  assert.deepEqual(status, [
    { service: "api", ownership: "external", state: "ready" },
    { service: "nodeGateway", ownership: "owned", state: "ready" },
  ]);
  assert.equal(spawned.length, 1);
  assert.deepEqual(spawned[0][1], ["infra/home-ai-gateway/src/server.mjs"]);
  assert.equal(spawned[0][2].env.GATEWAY_TOKEN, token);
  assert.equal("SYSTEM_SUPERVISOR_GATEWAY_TOKEN" in spawned[0][2].env, false);
  assert.equal("SUPABASE_SECRET_KEY" in spawned[0][2].env, false);
  assert.equal(spawned[0][2].env.TEMP, "D:\\GF_web_APP\\.cache\\tmp");
  assert.equal(spawned[0][2].shell, false);
  assert.equal(spawned[0][2].windowsHide, true);
  assert.equal(logs, 4);
});

test("supervisor refuses unknown applications on its loopback port without spawning or killing them", async () => {
  const spawned = [];
  let availabilityChecks = 0;
  const supervisor = new LocalSystemSupervisor(
    supervisorOptions({
      fetchImpl: async () => response({ status: "other-service" }),
      portIsAvailableImpl: async () => {
        availabilityChecks += 1;
        return false;
      },
      spawnImpl: (...args) => {
        spawned.push(args);
        return fakeChild();
      },
    }),
  );

  await assert.rejects(() => supervisor.start(), /startup failed/);
  assert.equal(availabilityChecks, 0);
  assert.equal(spawned.length, 0);
});

test("supervisor starts only absent services with allowlisted loopback environment and secret-free arguments", async () => {
  const running = new Set();
  const calls = [];
  const children = [];
  const fetchImpl = async (url) => {
    const parsed = new URL(url);
    const service = parsed.port === "3001" ? "api" : "nodeGateway";
    if (!running.has(service)) throw new Error("unreachable fixture");
    if (service === "api") {
      return parsed.pathname === "/health"
        ? response(apiHealth())
        : response(apiReady());
    }
    return response(gatewayHealth());
  };
  const supervisor = new LocalSystemSupervisor(
    supervisorOptions({
      parentEnv: {
        PATH: "D:\\tools",
        SYSTEMROOT: "C:\\Windows",
        PROGRAMFILES: "C:\\Program Files",
        PROGRAMW6432: "C:\\Program Files",
        SYSTEM_SUPERVISOR_GATEWAY_TOKEN: token,
        AI_GATEWAY_URL: "https://untrusted.example.invalid",
        SUPABASE_SECRET_KEY: "must-not-be-inherited",
        REV4_GRANT_KEY_ID: "test-key-v1",
        REV4_GRANT_PRIVATE_KEY_PEM_B64: "private-key-only-to-system-api",
        REV4_GRANT_PUBLIC_KEY_PEM_B64: "public-key-only-to-system-api",
        REV4_GRANT_PUBLIC_KEYRING_JSON: '{"test-key-v1":"active-public"}',
        LOCAL_AUDIO_ENABLED: "false",
        LOCAL_TTS_BASE_URL: "http://127.0.0.1:8090",
        LOCAL_TTS_AUTH_TOKEN: "tts-private-test-token",
        LOCAL_MEMORY_ENABLED: "true",
        LOCAL_VECTOR_MEMORY_ENABLED: "true",
        LOCAL_MEMORY_AUTO_STORE_ENABLED: "true",
        LOCAL_MEMORY_EMBEDDING_MODEL_KEY: `embeddinggemma:latest@${"ab".repeat(32)}/eg-ollama-rqd-v1-d768`,
        SYSTEM_READONLY_PLUGINS_ENABLED: "true",
        SYSTEM_CONNECTOR_OWNER_ID: "f47ac10b-58cc-4372-a567-0e02b2c3d479",
        GOOGLE_OAUTH_CLIENT_SECRET: "google-client-secret-test-only",
        GOOGLE_GMAIL_REFRESH_TOKEN: "gmail-refresh-token-test-only",
        MOODLE_WS_TOKEN: "moodle-token-test-only",
        AI_VECTOR_MEMORY_ENABLED: "true",
        AI_AUTOMATIC_MEMORY_ENABLED: "true",
        AI_MEMORY_EMBEDDING_MODEL_KEY: `embeddinggemma:latest@${"ab".repeat(32)}/eg-ollama-rqd-v1-d768`,
        AI_MEMORY_MIN_SIMILARITY: "0.81",
        OLLAMA_ROUTER_MODEL: "qwen3:1.7b",
        OLLAMA_MAX_LOADED_MODELS: "1",
        OLLAMA_NUM_CTX: "16384",
        EMBEDDING_MODEL: "embeddinggemma:latest",
        EMBEDDING_MODEL_DIGEST: "ab".repeat(32),
        OLLAMA_BASE_URL: "http://127.0.0.1:11434",
      },
      fetchImpl,
      portIsAvailableImpl: async () => true,
      spawnImpl: (executable, args, options) => {
        calls.push({ executable, args, options });
        const service = calls.length === 1 ? "api" : "nodeGateway";
        running.add(service);
        const child = fakeChild();
        children.push(child);
        return child;
      },
    }),
  );

  const status = await supervisor.start();
  await supervisor.stop();

  assert.deepEqual(
    status.map(({ service, ownership, state }) => ({
      service,
      ownership,
      state,
    })),
    [
      { service: "api", ownership: "owned", state: "ready" },
      { service: "nodeGateway", ownership: "owned", state: "ready" },
    ],
  );
  assert.equal(calls.length, 2);
  assert.equal(calls[0].executable, process.execPath);
  assert.deepEqual(calls[0].args, [
    "--env-file-if-exists=apps/api/.env",
    "apps/api/dist/main.js",
  ]);
  assert.ok(calls.every(({ args }) => !args.includes(token)));
  assert.equal(calls[0].options.env.LOCAL_DB_PATH, dbPath);
  assert.equal(calls[0].options.env.AI_GATEWAY_TOKEN, token);
  assert.equal(calls[1].options.env.AI_CORE_CONTEXT_LIMIT, "8192");
  assert.equal(calls[1].options.env.OLLAMA_ROUTER_MODEL, "qwen3:1.7b");
  assert.equal(calls[1].options.env.OLLAMA_MAX_LOADED_MODELS, "1");
  assert.equal(calls[1].options.env.PROGRAMFILES, "C:\\Program Files");
  assert.equal(calls[1].options.env.PROGRAMW6432, "C:\\Program Files");
  assert.equal("OLLAMA_NUM_CTX" in calls[1].options.env, false);
  assert.ok(calls[0].options.env.SYSTEM_INTERNAL_TOKEN.length >= 32);
  assert.equal(calls[0].options.env.REV4_GRANT_KEY_ID, "test-key-v1");
  assert.equal(
    calls[0].options.env.REV4_GRANT_PUBLIC_KEYRING_JSON,
    '{"test-key-v1":"active-public"}',
  );
  assert.equal(calls[0].options.env.LOCAL_AUDIO_ENABLED, "false");
  assert.equal(
    calls[0].options.env.LOCAL_TTS_BASE_URL,
    "http://127.0.0.1:8090",
  );
  assert.equal(calls[0].options.env.LOCAL_TTS_AUTH_TOKEN, "");
  assert.equal(calls[0].options.env.LOCAL_MEMORY_ENABLED, "true");
  assert.equal(calls[0].options.env.LOCAL_VECTOR_MEMORY_ENABLED, "true");
  assert.equal(calls[0].options.env.LOCAL_MEMORY_AUTO_STORE_ENABLED, "true");
  assert.equal(
    calls[0].options.env.LOCAL_MEMORY_EMBEDDING_MODEL_KEY,
    `embeddinggemma:latest@${"ab".repeat(32)}/eg-ollama-rqd-v1-d768`,
  );
  assert.equal(calls[0].options.env.SYSTEM_READONLY_PLUGINS_ENABLED, "true");
  assert.equal(
    calls[0].options.env.SYSTEM_CONNECTOR_OWNER_ID,
    "f47ac10b-58cc-4372-a567-0e02b2c3d479",
  );
  assert.equal(
    calls[0].options.env.GOOGLE_OAUTH_CLIENT_SECRET,
    "google-client-secret-test-only",
  );
  assert.equal(
    calls[0].options.env.GOOGLE_GMAIL_REFRESH_TOKEN,
    "gmail-refresh-token-test-only",
  );
  assert.equal(calls[0].options.env.MOODLE_WS_TOKEN, "moodle-token-test-only");
  assert.equal("GOOGLE_OAUTH_CLIENT_SECRET" in calls[1].options.env, false);
  assert.equal("GOOGLE_GMAIL_REFRESH_TOKEN" in calls[1].options.env, false);
  assert.equal("MOODLE_WS_TOKEN" in calls[1].options.env, false);
  assert.equal(
    calls[0].options.env.REV4_GRANT_PRIVATE_KEY_PEM_B64,
    "private-key-only-to-system-api",
  );
  assert.equal(calls[0].options.env.HOST, "127.0.0.1");
  assert.equal(calls[0].options.env.PORT, "3001");
  assert.equal(calls[0].options.env.AI_GATEWAY_URL, "http://127.0.0.1:3002");
  assert.equal(calls[1].options.env.GATEWAY_TOKEN, token);
  assert.equal(calls[1].options.env.PORT, "3002");
  assert.equal(calls[1].options.env.SYSTEM_BASE_URL, "http://127.0.0.1:3001");
  assert.equal(
    calls[1].options.env.SYSTEM_INTERNAL_TOKEN,
    calls[0].options.env.SYSTEM_INTERNAL_TOKEN,
  );
  assert.notEqual(calls[1].options.env.SYSTEM_INTERNAL_TOKEN, token);
  assert.equal("REV4_GRANT_PRIVATE_KEY_PEM_B64" in calls[1].options.env, false);
  assert.equal(calls[1].options.env.LOCAL_AUDIO_ENABLED, "false");
  assert.equal(
    calls[1].options.env.LOCAL_TTS_BASE_URL,
    "http://127.0.0.1:8090",
  );
  assert.equal(calls[1].options.env.LOCAL_TTS_AUTH_TOKEN, "");
  assert.equal("LOCAL_MEMORY_ENABLED" in calls[1].options.env, false);
  assert.equal("LOCAL_VECTOR_MEMORY_ENABLED" in calls[1].options.env, false);
  assert.equal(
    "LOCAL_MEMORY_AUTO_STORE_ENABLED" in calls[1].options.env,
    false,
  );
  assert.equal(
    "LOCAL_MEMORY_EMBEDDING_MODEL_KEY" in calls[1].options.env,
    false,
  );
  assert.equal(calls[1].options.env.AI_VECTOR_MEMORY_ENABLED, "true");
  assert.equal(calls[1].options.env.AI_AUTOMATIC_MEMORY_ENABLED, "true");
  assert.equal(
    calls[1].options.env.AI_MEMORY_EMBEDDING_MODEL_KEY,
    `embeddinggemma:latest@${"ab".repeat(32)}/eg-ollama-rqd-v1-d768`,
  );
  assert.equal(calls[1].options.env.EMBEDDING_MODEL_DIGEST, "ab".repeat(32));
  assert.equal("EMBEDDING_MODEL_DIGEST" in calls[0].options.env, false);
  assert.equal(calls[1].options.env.AI_MEMORY_MIN_SIMILARITY, "0.81");
  assert.equal("SUPABASE_SECRET_KEY" in calls[0].options.env, false);
  assert.equal("SUPABASE_SECRET_KEY" in calls[1].options.env, false);
  assert.deepEqual(
    children.map(({ kills }) => kills),
    [["SIGTERM"], ["SIGTERM"]],
  );
});

test("supervisor starts and owns lazy F5 and TTS services only after resource preflight", async () => {
  const running = new Set();
  const calls = [];
  const supervisor = new LocalSystemSupervisor(
    supervisorOptions({
      config: resolveSupervisorConfig(
        configEnv({ LOCAL_AUDIO_ENABLED: "true" }),
        rootDir,
      ),
      parentEnv: {
        PATH: "D:\\tools",
        SYSTEMROOT: "C:\\Windows",
        SYSTEM_SUPERVISOR_GATEWAY_TOKEN: token,
        LOCAL_AUDIO_ENABLED: "true",
      },
      audioResourceReadyImpl: async () => true,
      fetchImpl: async (url) => {
        const parsed = new URL(url);
        if (!running.has(parsed.port)) throw new Error("unreachable fixture");
        if (parsed.port === "8092") return response(f5WarmHealth(false));
        if (parsed.port === "8090") return response(ttsHealth());
        if (parsed.port === "3001") {
          return parsed.pathname === "/health"
            ? response(apiHealth())
            : response(apiReady());
        }
        if (parsed.port === "3002") return response(gatewayHealth());
        throw new Error("unexpected probe");
      },
      portIsAvailableImpl: async () => true,
      spawnImpl: (executable, args, options) => {
        calls.push({ executable, args, options });
        const service =
          args[0] === "scripts/f5_service.py"
            ? "f5Warm"
            : args[0] === "app.main:app"
              ? "ttsApi"
              : args.includes("apps/api/dist/main.js")
                ? "api"
                : "nodeGateway";
        running.add(
          service === "f5Warm"
            ? "8092"
            : service === "ttsApi"
              ? "8090"
              : service === "api"
                ? "3001"
                : "3002",
        );
        return fakeChild();
      },
    }),
  );

  const status = await supervisor.start();
  await supervisor.stop();

  assert.deepEqual(
    status.map(({ service, ownership, state }) => ({
      service,
      ownership,
      state,
    })),
    [
      { service: "f5Warm", ownership: "owned", state: "ready" },
      { service: "ttsApi", ownership: "owned", state: "ready" },
      { service: "api", ownership: "owned", state: "ready" },
      { service: "nodeGateway", ownership: "owned", state: "ready" },
    ],
  );
  assert.deepEqual(calls[0].args, ["scripts/f5_service.py"]);
  assert.equal(calls[1].args[0], "app.main:app");
  assert.equal(calls[1].options.env.TTS_HOST, "127.0.0.1");
  assert.equal(calls[1].options.env.TTS_PORT, "8090");
  assert.equal(calls[1].options.env.TTS_AUTH_TOKEN.length >= 32, true);
  assert.equal(
    calls[0].options.env.F5_WARM_TOKEN,
    calls[1].options.env.TTS_AUTH_TOKEN,
  );
  assert.equal(calls[2].options.env.LOCAL_AUDIO_ENABLED, "true");
  assert.equal(
    calls[2].options.env.LOCAL_TTS_AUTH_TOKEN,
    calls[1].options.env.TTS_AUTH_TOKEN,
  );
  assert.deepEqual(
    calls.map(({ options }) => options.env.TEMP),
    Array(4).fill("D:\\GF_web_APP\\.cache\\tmp"),
  );
});

test("supervisor keeps Core running and disables Audio when resource preflight fails", async () => {
  const running = new Set();
  const calls = [];
  const supervisor = new LocalSystemSupervisor(
    supervisorOptions({
      config: resolveSupervisorConfig(
        configEnv({ LOCAL_AUDIO_ENABLED: "true" }),
        rootDir,
      ),
      parentEnv: {
        PATH: "D:\\tools",
        SYSTEMROOT: "C:\\Windows",
        SYSTEM_SUPERVISOR_GATEWAY_TOKEN: token,
        LOCAL_AUDIO_ENABLED: "true",
        LOCAL_TTS_AUTH_TOKEN:
          "secret-that-is-never-forwarded-when-audio-is-off",
      },
      audioResourceReadyImpl: async () => false,
      fetchImpl: async (url) => {
        const parsed = new URL(url);
        if (!running.has(parsed.port)) throw new Error("unreachable fixture");
        if (parsed.port === "3001") {
          return parsed.pathname === "/health"
            ? response(apiHealth())
            : response(apiReady());
        }
        if (parsed.port === "3002") return response(gatewayHealth());
        throw new Error("Audio must not start without resource headroom");
      },
      portIsAvailableImpl: async () => true,
      spawnImpl: (_executable, args, options) => {
        calls.push({ args, options });
        const service = args.includes("apps/api/dist/main.js")
          ? "3001"
          : "3002";
        running.add(service);
        return fakeChild();
      },
    }),
  );

  const status = await supervisor.start();
  await supervisor.stop();

  assert.deepEqual(
    status.map(({ service, ownership, state }) => ({
      service,
      ownership,
      state,
    })),
    [
      { service: "f5Warm", ownership: "not-started", state: "degraded" },
      { service: "ttsApi", ownership: "not-started", state: "degraded" },
      { service: "api", ownership: "owned", state: "ready" },
      { service: "nodeGateway", ownership: "owned", state: "ready" },
    ],
  );
  assert.equal(calls.length, 2);
  assert.equal(calls[0].options.env.LOCAL_AUDIO_ENABLED, "false");
  assert.equal(calls[0].options.env.LOCAL_TTS_AUTH_TOKEN, "");
  assert.equal(calls[1].options.env.LOCAL_AUDIO_ENABLED, "false");
  assert.equal(calls[1].options.env.LOCAL_TTS_AUTH_TOKEN, "");
});

test("supervisor restarts an exited owned service and then stops only owned children", async () => {
  const running = new Set();
  const calls = [];
  const children = [];
  const fetchImpl = async (url) => {
    const parsed = new URL(url);
    const service = parsed.port === "3001" ? "api" : "nodeGateway";
    if (!running.has(service)) throw new Error("unreachable fixture");
    return service === "api"
      ? parsed.pathname === "/health"
        ? response(apiHealth())
        : response(apiReady())
      : response(gatewayHealth());
  };
  const supervisor = new LocalSystemSupervisor(
    supervisorOptions({
      fetchImpl,
      portIsAvailableImpl: async () => true,
      spawnImpl: (_executable, _args, options) => {
        calls.push(options);
        const service =
          calls.length === 1 || calls.length === 3 ? "api" : "nodeGateway";
        running.add(service);
        const child = fakeChild();
        children.push(child);
        return child;
      },
    }),
  );
  await supervisor.start();

  const stopController = new AbortController();
  const monitor = supervisor.superviseUntilStopped(stopController.signal);
  children[0].exitCode = 1;
  children[0].emit("exit", 1, null);
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  stopController.abort();
  await monitor;
  await supervisor.stop();

  assert.equal(calls.length, 3);
  assert.equal(children.length, 3);
  assert.deepEqual(children[0].kills, []);
  assert.deepEqual(children[1].kills, ["SIGTERM"]);
  assert.deepEqual(children[2].kills, ["SIGTERM"]);
});

test("supervisor restarts an owned service after repeated readiness failures", async () => {
  const running = new Set();
  let apiLaunches = 0;
  let gatewayLaunches = 0;
  let apiIsReady = true;
  const children = [];
  const lifecycle = [];
  const stopController = new AbortController();
  const fetchImpl = async (url) => {
    const parsed = new URL(url);
    const service = parsed.port === "3001" ? "api" : "nodeGateway";
    if (!running.has(service)) throw new Error("unreachable fixture");
    if (parsed.port === "3001" && parsed.pathname === "/health") {
      return response(apiHealth());
    }
    if (parsed.port === "3001" && parsed.pathname === "/ready") {
      return apiIsReady
        ? response(apiReady())
        : response({ status: "degraded", service: "api" }, 503);
    }
    if (parsed.port === "3002") return response(gatewayHealth());
    throw new Error("unexpected probe");
  };
  const supervisor = new LocalSystemSupervisor(
    supervisorOptions({
      fetchImpl,
      healthCheckIntervalMs: 1,
      healthFailureLimit: 2,
      maxRestarts: 1,
      portIsAvailableImpl: async () => true,
      spawnImpl: (_executable, args) => {
        if (args[0] === "--env-file-if-exists=apps/api/.env") {
          apiLaunches += 1;
          if (apiLaunches > 1) apiIsReady = true;
          running.add("api");
        } else {
          gatewayLaunches += 1;
          running.add("nodeGateway");
        }
        const child = fakeChild();
        children.push(child);
        return child;
      },
      log: (event) => {
        lifecycle.push(event);
        if (event === "restarted") stopController.abort();
      },
    }),
  );

  await supervisor.start();
  apiIsReady = false;
  await supervisor.superviseUntilStopped(stopController.signal);
  await supervisor.stop();

  assert.equal(apiLaunches, 2);
  assert.equal(gatewayLaunches, 1);
  assert.ok(lifecycle.includes("health-check"));
  assert.ok(lifecycle.includes("restarted"));
  assert.deepEqual(children[0].kills, ["SIGTERM"]);
  assert.deepEqual(children[1].kills, ["SIGTERM"]);
  assert.deepEqual(children[2].kills, ["SIGTERM"]);
});
