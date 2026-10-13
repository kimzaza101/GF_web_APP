import assert from "node:assert/strict";
import test from "node:test";

import {
  FAKE_CALENDAR_OWNER_A,
  FAKE_CALENDAR_OWNER_B,
  FakeCalendarPlugin,
} from "../apps/api/dist/plugins/fake-calendar.plugin.js";
import {
  FAKE_MOODLE_COURSE_A,
  FAKE_MOODLE_COURSE_B,
  FAKE_MOODLE_OWNER_A,
  FAKE_MOODLE_OWNER_B,
  FakeMoodlePlugin,
} from "../apps/api/dist/plugins/fake-moodle.plugin.js";
import {
  PluginExecutionError,
  PluginRegistry,
} from "../apps/api/dist/plugins/plugin-registry.js";
import { z } from "../node_modules/zod/index.js";

function plugin(overrides = {}) {
  return {
    manifest: {
      id: "test.sample-provider",
      version: "1.0.0",
      providerType: "builtin",
      capabilities: ["sample.read"],
      effect: "read",
      timeoutMs: 100,
      maxRetries: 0,
      enabled: true,
      secretRefs: [],
      allowedExternalHosts: [],
      ...overrides,
    },
    inputSchema: z.object({}).strict(),
    outputSchema: z.object({ value: z.string() }).strict(),
    async execute() {
      return { value: "ok" };
    },
  };
}

test("plugin registry lists only strict manifests and rejects duplicate IDs", () => {
  const registry = new PluginRegistry([new FakeCalendarPlugin()]);
  assert.deepEqual(
    registry.catalog().map(({ id }) => id),
    ["builtin.fake-calendar"],
  );
  assert.throws(
    () => registry.register(new FakeCalendarPlugin()),
    /already registered/u,
  );
  assert.throws(
    () => registry.register(plugin({ extra: true })),
    /manifest is invalid/u,
  );
});

test("fake calendar filters by authenticated owner and half-open interval overlap", async () => {
  const registry = new PluginRegistry([new FakeCalendarPlugin()]);
  const resultA = await registry.invoke(
    "builtin.fake-calendar",
    FAKE_CALENDAR_OWNER_A,
    {
      startAt: "2026-10-10T02:30:00.000Z",
      endAt: "2026-10-10T04:00:00.000Z",
    },
  );
  const resultB = await registry.invoke(
    "builtin.fake-calendar",
    FAKE_CALENDAR_OWNER_B,
    {
      startAt: "2026-10-10T02:00:00.000Z",
      endAt: "2026-10-10T03:00:00.000Z",
    },
  );

  assert.deepEqual(resultA, {
    items: [
      {
        title: "Owner A planning",
        startAt: "2026-10-10T02:00:00.000Z",
        endAt: "2026-10-10T03:00:00.000Z",
      },
    ],
  });
  assert.deepEqual(resultB, {
    items: [
      {
        title: "Owner B private event",
        startAt: "2026-10-10T02:30:00.000Z",
        endAt: "2026-10-10T03:30:00.000Z",
      },
    ],
  });
});

test("fake Moodle filters assignments by owner, course, and half-open due range", async () => {
  const registry = new PluginRegistry([new FakeMoodlePlugin()]);
  const query = {
    courseId: FAKE_MOODLE_COURSE_A,
    dueFrom: "2026-10-12T17:00:00.000Z",
    dueBefore: "2026-10-13T17:00:00.000Z",
  };

  assert.deepEqual(
    await registry.invoke("builtin.fake-moodle", FAKE_MOODLE_OWNER_A, query),
    {
      assignments: [
        {
          courseId: FAKE_MOODLE_COURSE_A,
          courseName: "Systems Engineering",
          title: "Architecture reflection",
          dueAt: "2026-10-12T17:00:00.000Z",
          submitted: false,
        },
      ],
    },
  );
  assert.deepEqual(
    await registry.invoke("builtin.fake-moodle", FAKE_MOODLE_OWNER_B, query),
    { assignments: [] },
  );
  assert.deepEqual(
    await registry.invoke("builtin.fake-moodle", FAKE_MOODLE_OWNER_A, {
      ...query,
      courseId: FAKE_MOODLE_COURSE_B,
    }),
    { assignments: [] },
  );
  await assert.rejects(
    registry.invoke("builtin.fake-moodle", FAKE_MOODLE_OWNER_A, {
      ...query,
      extra: "not allowed",
    }),
    (error) =>
      error instanceof PluginExecutionError &&
      error.code === "PLUGIN_INPUT_INVALID",
  );
});

test("plugin registry rejects unknown, disabled, and malformed calls before execution", async () => {
  const unavailable = plugin({ id: "test.disabled-plugin", enabled: false });
  const registry = new PluginRegistry([plugin(), unavailable]);

  await assert.rejects(
    registry.invoke("missing.plugin", FAKE_CALENDAR_OWNER_A, {}),
    (error) =>
      error instanceof PluginExecutionError &&
      error.code === "PLUGIN_NOT_FOUND",
  );
  await assert.rejects(
    registry.invoke("test.disabled-plugin", FAKE_CALENDAR_OWNER_A, {}),
    (error) =>
      error instanceof PluginExecutionError &&
      error.code === "PLUGIN_UNAVAILABLE",
  );
  await assert.rejects(
    registry.invoke("test.sample-provider", "invalid-owner", {}),
    (error) =>
      error instanceof PluginExecutionError &&
      error.code === "PLUGIN_INPUT_INVALID",
  );
  await assert.rejects(
    registry.invoke("test.sample-provider", FAKE_CALENDAR_OWNER_A, {
      injected: true,
    }),
    (error) =>
      error instanceof PluginExecutionError &&
      error.code === "PLUGIN_INPUT_INVALID",
  );
});

test("plugin registry bounds execution and validates plugin output", async () => {
  const slow = plugin({ id: "test.slow-provider", timeoutMs: 50 });
  slow.execute = () =>
    new Promise((resolve) => setTimeout(() => resolve({ value: "late" }), 120));
  const malformed = plugin({ id: "test.malformed-provider" });
  malformed.execute = async () => ({
    value: "ok",
    ownerId: FAKE_CALENDAR_OWNER_B,
  });
  const registry = new PluginRegistry([slow, malformed]);

  await assert.rejects(
    registry.invoke("test.slow-provider", FAKE_CALENDAR_OWNER_A, {}),
    (error) =>
      error instanceof PluginExecutionError && error.code === "PLUGIN_TIMEOUT",
  );
  await assert.rejects(
    registry.invoke("test.malformed-provider", FAKE_CALENDAR_OWNER_A, {}),
    (error) =>
      error instanceof PluginExecutionError &&
      error.code === "PLUGIN_OUTPUT_INVALID",
  );
});

test("plugin registry propagates caller cancellation and skips retries", async () => {
  let calls = 0;
  const slow = plugin({
    id: "test.cancellable-provider",
    maxRetries: 2,
  });
  slow.execute = async (_input, { signal }) => {
    calls += 1;
    await new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(new Error("aborted")), {
        once: true,
      });
    });
    return { value: "unexpected" };
  };
  const registry = new PluginRegistry([slow]);
  const controller = new AbortController();
  const execution = registry.invoke(
    "test.cancellable-provider",
    FAKE_CALENDAR_OWNER_A,
    {},
    controller.signal,
  );
  controller.abort();

  await assert.rejects(
    execution,
    (error) =>
      error instanceof PluginExecutionError &&
      error.code === "PLUGIN_CANCELLED",
  );
  assert.equal(calls, 1);
  const alreadyCancelled = new AbortController();
  alreadyCancelled.abort();
  await assert.rejects(
    registry.invoke(
      "test.cancellable-provider",
      FAKE_CALENDAR_OWNER_A,
      {},
      alreadyCancelled.signal,
    ),
    (error) =>
      error instanceof PluginExecutionError &&
      error.code === "PLUGIN_CANCELLED",
  );
  assert.equal(calls, 1);
});
