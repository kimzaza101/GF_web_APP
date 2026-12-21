import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import ts from "typescript";
import * as contracts from "@secretary/contracts";

function compile(relative, modules = {}) {
  const source = fs.readFileSync(new URL(relative, import.meta.url), "utf8");
  const javascript = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      experimentalDecorators: true,
    },
  }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", javascript)(
    (name) => {
      if (!(name in modules)) throw new Error(`Unmocked import: ${name}`);
      return modules[name];
    },
    module,
    module.exports,
  );
  return module.exports;
}

const engine = compile("../apps/client/src/app/core/device-read-cache.ts");
const { DeviceReadCache, ReadSupersededError } = engine;
const tick = () => new Promise((resolve) => setImmediate(resolve));
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function storage() {
  let text = null;
  return {
    get: async () => text,
    set: async (value) => {
      text = value;
    },
    remove: async () => {
      text = null;
    },
    text: () => text,
  };
}
function options(key, load, apply = () => {}) {
  return {
    key,
    load,
    apply,
    parse: (value) => {
      assert.ok(Array.isArray(value));
      return value;
    },
  };
}
async function fixture() {
  let now = 100_000;
  const disk = storage();
  const cache = new DeviceReadCache(disk, () => now);
  await cache.setScope("owner:device:session", now + 30 * 86400_000);
  return {
    cache,
    disk,
    advance: (ms) => {
      now += ms;
    },
    now: () => now,
  };
}

test("cold reads wait for System; cached reads complete before a delayed System refresh", async () => {
  const { cache, advance } = await fixture();
  const first = deferred();
  let displayed = null;
  const cold = cache.read(
    options(
      "tasks:limit=50",
      () => first.promise,
      (value) => {
        displayed = value;
      },
    ),
  );
  await tick();
  assert.equal(displayed, null);
  first.resolve(["v1"]);
  await cold;
  advance(31_000);
  const refresh = deferred();
  assert.deepEqual(
    await cache.read(
      options(
        "tasks:limit=50",
        () => refresh.promise,
        (value) => {
          displayed = value;
        },
      ),
    ),
    ["v1"],
  );
  assert.deepEqual(displayed, ["v1"]);
  refresh.resolve(["v2"]);
  await tick();
  assert.deepEqual(displayed, ["v2"]);
});

test("fresh tab revisits coalesce requests and skip the network for thirty seconds", async () => {
  const { cache } = await fixture();
  let calls = 0;
  const pending = deferred();
  const load = () => {
    calls++;
    return pending.promise;
  };
  const a = cache.read(options("tasks:", load));
  const b = cache.read(options("tasks:", load));
  await tick();
  assert.equal(calls, 1);
  pending.resolve([]);
  await Promise.all([a, b]);
  await cache.read(
    options("tasks:", () => {
      throw Error("must not fetch");
    }),
  );
});

test("encrypted-storage adapter restores cached data across process restarts and survives offline refresh", async () => {
  const { cache, disk, advance, now } = await fixture();
  await cache.read(
    options("notes:query=Thai&limit=50", async () => ["private note"]),
  );
  await tick();
  advance(31_000);
  const restarted = new DeviceReadCache(disk, now);
  await restarted.setScope("owner:device:session", now() + 86400_000);
  let failure;
  assert.deepEqual(
    await restarted.read({
      ...options("notes:query=Thai&limit=50", async () => {
        throw new TypeError("offline");
      }),
      onRefreshError: (error) => {
        failure = error;
      },
    }),
    ["private note"],
  );
  await tick();
  assert.equal(failure.message, "offline");
});

test("query, page-size, cursor and calendar-range snapshots remain separate", async () => {
  const { cache } = await fixture();
  const keys = [
    "notes:limit=3",
    "notes:limit=50",
    "notes:query=a&limit=50",
    "notes:cursor=next",
    "events:start=Oct&end=Nov",
    "events:start=Nov&end=Dec",
  ];
  for (const key of keys) await cache.read(options(key, async () => [key]));
  for (const key of keys)
    assert.deepEqual(
      await cache.read(
        options(key, () => {
          throw Error("unexpected fetch");
        }),
      ),
      [key],
    );
});

test("a confirmed write invalidates all filtered snapshots and suppresses pre-write responses", async () => {
  const { cache, advance } = await fixture();
  await cache.read(options("tasks:todo", async () => ["old"]));
  advance(31_000);
  const pending = deferred();
  let displayed;
  await cache.read(
    options(
      "tasks:todo",
      () => pending.promise,
      (value) => {
        displayed = value;
      },
    ),
  );
  cache.invalidate("tasks");
  pending.resolve(["late old"]);
  await tick();
  assert.deepEqual(displayed, ["old"]);
  assert.deepEqual(
    await cache.read(options("tasks:todo", async () => ["new"])),
    ["new"],
  );
});

test("logout clears memory and disk, and late responses cannot repopulate them", async () => {
  const { cache, disk } = await fixture();
  await cache.read(options("tasks:", async () => ["private"]));
  const pending = deferred();
  const late = cache.read({
    ...options("notes:", () => pending.promise),
    force: true,
  });
  await tick();
  await cache.setScope(null);
  pending.resolve(["private late"]);
  await assert.rejects(late, ReadSupersededError);
  assert.equal(disk.text(), null);
});

test("owner/session replacement and expiry cannot read the preceding replica", async () => {
  const { cache, disk, advance, now } = await fixture();
  await cache.read(options("tasks:", async () => ["owner one"]));
  await tick();
  const other = new DeviceReadCache(disk, now);
  await other.setScope("owner-two:device:session", now() + 1000);
  assert.deepEqual(
    await other.read(options("tasks:", async () => ["owner two"])),
    ["owner two"],
  );
  advance(1001);
  assert.deepEqual(
    await other.read(options("tasks:", async () => ["fresh only"])),
    ["fresh only"],
  );
});

test("seven-day expiry, corrupt snapshots and storage failure fall back to System", async () => {
  const { cache, disk, now, advance } = await fixture();
  await cache.read(options("tasks:", async () => ["expired"]));
  advance(8 * 86400_000);
  assert.deepEqual(await cache.read(options("tasks:", async () => ["fresh"])), [
    "fresh",
  ]);
  await disk.set("bad json");
  const restarted = new DeviceReadCache(disk, now);
  await restarted.setScope("owner:device:session", now() + 86400_000);
  assert.deepEqual(
    await restarted.read(options("tasks:", async () => ["valid"])),
    ["valid"],
  );
  const broken = new DeviceReadCache(
    {
      get: async () => {
        throw Error("storage");
      },
      set: async () => {
        throw Error("full");
      },
      remove: async () => {
        throw Error("locked");
      },
    },
    now,
  );
  await broken.setScope("owner", now() + 86400_000);
  assert.deepEqual(
    await broken.read(options("tasks:", async () => ["available"])),
    ["available"],
  );
  await broken.setScope(null);
});

test("cache bounds count UTF-8 bytes and discard oversized items", async () => {
  const { cache, disk } = await fixture();
  for (let i = 0; i < 30; i++)
    await cache.read(options(`notes:${i}`, async () => [i]));
  await cache.read(
    options("notes:large", async () => ["ก".repeat(512 * 1024)]),
  );
  await tick();
  assert.ok(Buffer.byteLength(disk.text()) <= 512 * 1024);
  assert.ok(JSON.parse(disk.text()).entries.length <= 24);
});

function signal(value) {
  const state = () => value;
  state.set = (next) => {
    value = next;
  };
  state.update = (update) => {
    value = update(value);
  };
  state.asReadonly = () => state;
  return state;
}
function service(name, cache, api) {
  class ApiClientService {}
  class DeviceReadCacheService {}
  class DeviceCalendarService {}
  const instances = {
    ApiClientService: api,
    DeviceReadCacheService: cache,
    DeviceCalendarService: { schedule() {} },
  };
  const exports = compile(
    `../apps/client/src/app/core/${name}-api.service.ts`,
    {
      "@angular/core": {
        Injectable: () => (value) => value,
        signal,
        inject: (token) => instances[token.name],
      },
      "@secretary/contracts": contracts,
      "./api-client.service": { ApiClientService },
      "./device-read-cache.service": { DeviceReadCacheService },
      "./device-read-cache": engine,
      "./device-calendar.service": { DeviceCalendarService },
    },
  );
  return new (Object.values(exports)[0])();
}
function task(version = 1) {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    user_id: "22222222-2222-4222-8222-222222222222",
    title: "fixture",
    description: null,
    status: "todo",
    priority: "medium",
    due_date: null,
    due_at: null,
    completed_at: null,
    version,
    created_at: "2026-10-21T00:00:00Z",
    updated_at: "2026-10-21T00:00:00Z",
  };
}

test("TaskApi displays persisted items offline, sends versioned writes and invalidates after success", async () => {
  const { cache, advance } = await fixture();
  const requests = [];
  let offline = false;
  let version = 1;
  const api = {
    usesLocalBusinessData: true,
    requestBusinessData: async (...args) => {
      requests.push(args);
      if (offline) throw Error("offline");
      if (args[2]?.method === "PATCH") return task(++version);
      return { items: [task(version)], next_cursor: null };
    },
  };
  const tasks = service("task", cache, api);
  await tasks.loadTasks();
  advance(31_000);
  offline = true;
  await tasks.loadTasks();
  await tick();
  assert.equal(tasks.tasks()[0].version, 1);
  assert.match(tasks.error(), /เก็บไว้ในเครื่อง/u);
  offline = false;
  await tasks.updateTask(task().id, { title: "edited" });
  assert.equal(JSON.parse(requests.at(-1)[2].body).expected_version, 1);
  await tasks.loadTasks();
  assert.equal(tasks.tasks()[0].version, 2);
  await cache.setScope(null);
  assert.deepEqual(tasks.tasks(), []);
});

test("calendar month and note search races cannot replace the latest selection", async () => {
  const { cache } = await fixture();
  for (const name of ["event", "note"]) {
    const slow = deferred();
    let calls = 0;
    const api = {
      requestBusinessData: () =>
        ++calls === 1
          ? slow.promise
          : Promise.resolve({ items: [], next_cursor: null }),
    };
    const client = service(name, cache, api);
    const first =
      name === "event"
        ? client.loadEvents("2026-10-01T00:00:00Z", "2026-11-01T00:00:00Z")
        : client.loadNotes("old");
    await tick();
    await (name === "event"
      ? client.loadEvents("2026-11-01T00:00:00Z", "2026-12-01T00:00:00Z")
      : client.loadNotes("new"));
    slow.resolve({ items: [], next_cursor: "stale-cursor" });
    await first;
    assert.equal(client.nextCursor(), null);
  }
});

test("paired local guards open without invoking network verification or refresh", async () => {
  class AuthService {}
  class DeviceSessionService {}
  class Router {}
  const RUNTIME_CONFIG = Symbol("config");
  const instances = new Map([
    [
      AuthService,
      {
        getVerifiedUser: () => {
          throw Error("must not verify");
        },
      },
    ],
    [
      DeviceSessionService,
      {
        canOpenCachedPages: async () => true,
        getAccessToken: () => {
          throw Error("must not refresh");
        },
      },
    ],
    [Router, { createUrlTree: (route) => route }],
    [RUNTIME_CONFIG, { systemDataBackend: "local" }],
  ]);
  const guards = compile("../apps/client/src/app/core/auth.guard.ts", {
    "@angular/core": { inject: (token) => instances.get(token) },
    "@angular/router": { Router },
    "./auth.service": { AuthService },
    "./device-session.service": { DeviceSessionService },
    "./runtime-config": { RUNTIME_CONFIG },
    "./device-session-route-policy.mjs": {
      requiresPairedDeviceSession: () => true,
    },
  });
  assert.equal(await guards.requireAuthGuard({}, { url: "/home" }), true);
  assert.equal(
    await guards.requireDeviceSessionGuard({}, { url: "/tasks" }),
    true,
  );
  assert.deepEqual(await guards.publicOnlyGuard(), ["/home"]);
});

test("native adapter persists through secure storage while browser cache stays in memory", async () => {
  for (const native of [true, false]) {
    const calls = [];
    const { DeviceReadCacheService } = compile(
      "../apps/client/src/app/core/device-read-cache.service.ts",
      {
        "@angular/core": { Injectable: () => (value) => value },
        "./device-read-cache": engine,
        "./native-secure-storage": {
          isNativePlatform: native,
          getSecureItem: async (key) => {
            calls.push(["get", key]);
            return null;
          },
          setSecureItem: async (key, value) => {
            calls.push(["set", key, value]);
          },
          removeSecureItem: async (key) => {
            calls.push(["remove", key]);
          },
        },
      },
    );
    const adapter = new DeviceReadCacheService();
    await adapter.setSession({
      ownerId: "owner",
      userId: "user",
      deviceId: "device",
      sessionId: "session",
      refreshExpiresAt: new Date(Date.now() + 86400_000).toISOString(),
      accessToken: "do-not-persist",
      refreshToken: "do-not-persist",
    });
    await adapter.read(options("notes:", async () => ["private"]));
    await tick();
    assert.equal(
      calls.some(([action]) => action === "set"),
      native,
    );
    assert.doesNotMatch(JSON.stringify(calls), /do-not-persist/u);
    await adapter.setSession(null);
    if (native) assert.equal(calls.at(-1)[0], "remove");
  }
});

test("restored local shell access checks refresh expiry without any server call", async () => {
  class AuthService {}
  class RelayNetworkService {}
  class DeviceReadCacheService {}
  const RUNTIME_CONFIG = Symbol("config");
  const stored = new Map();
  const cache = new DeviceReadCache(null);
  const observedSessions = [];
  const instances = new Map([
    [AuthService, {}],
    [RelayNetworkService, {}],
    [RUNTIME_CONFIG, {}],
    [
      DeviceReadCacheService,
      {
        setSession: async (value) => {
          observedSessions.push(value);
          await cache.setScope(
            value?.sessionId ?? null,
            Date.parse(value?.refreshExpiresAt ?? ""),
          );
        },
      },
    ],
  ]);
  const { DeviceSessionService } = compile(
    "../apps/client/src/app/core/device-session.service.ts",
    {
      "@angular/core": {
        Injectable: () => (value) => value,
        signal,
        inject: (token) => instances.get(token),
      },
      "@secretary/contracts": contracts,
      "./auth.service": { AuthService },
      "./relay-network.service": { RelayNetworkService },
      "./device-read-cache.service": { DeviceReadCacheService },
      "./runtime-config": { RUNTIME_CONFIG },
      "./native-secure-storage": {
        isNativePlatform: true,
        initializeNativeSecureStorage: async () => {},
        getSecureItem: async (key) => stored.get(key) ?? null,
        setSecureItem: async (key, value) => stored.set(key, value),
        removeSecureItem: async (key) => stored.delete(key),
      },
      "./tab-device-session-store.mjs": { TAB_DEVICE_SESSION_KEY: "session" },
    },
  );
  const future = new Date(Date.now() + 86400_000).toISOString();
  const value = {
    accessToken: "a".repeat(48),
    refreshToken: "r".repeat(48),
    accessExpiresAt: "2026-01-01T00:00:00Z",
    refreshExpiresAt: future,
    sessionId: "11111111-1111-4111-8111-111111111111",
    userId: "22222222-2222-4222-8222-222222222222",
    ownerId: "33333333-3333-4333-8333-333333333333",
    deviceId: "44444444-4444-4444-8444-444444444444",
  };
  stored.set("session", JSON.stringify(value));
  const restored = new DeviceSessionService();
  assert.equal(await restored.canOpenCachedPages(), true);
  assert.equal(observedSessions.at(-1).sessionId, value.sessionId);
  await restored.clearLocal();
  assert.equal(await restored.canOpenCachedPages(), false);
  stored.set(
    "session",
    JSON.stringify({ ...value, refreshExpiresAt: "2026-01-01T00:00:00Z" }),
  );
  const expired = new DeviceSessionService();
  assert.equal(await expired.canOpenCachedPages(), false);
  assert.equal(stored.has("session"), false);
});
