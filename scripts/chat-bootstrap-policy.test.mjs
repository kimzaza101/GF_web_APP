import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { ApiRoutes } from "@secretary/contracts";

const sourcePath = path.resolve("apps/client/src/app/core/chat-api.service.ts");
const sourceUrl = pathToFileURL(sourcePath).href;
const injectionKey = Symbol.for("w05-chat-bootstrap-test-injections");
const moduleUrl = (source) =>
  `data:text/javascript,${encodeURIComponent(source)}`;
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === sourceUrl) {
      const mocks = {
        "@angular/core":
          "export const Injectable = () => value => value; export function inject(token) { return globalThis[Symbol.for('w05-chat-bootstrap-test-injections')][typeof token === 'symbol' ? Symbol.keyFor(token) : token.name]; }",
        "./api-client.service": "export class ApiClientService {}",
        "./device-all-day.service": "export class DeviceAllDayService {}",
        "./profile-api.service": "export class ProfileApiService {}",
        "./runtime-config":
          "export const RUNTIME_CONFIG = Symbol.for('RuntimeConfig');",
      };
      if (mocks[specifier]) {
        return { url: moduleUrl(mocks[specifier]), shortCircuit: true };
      }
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
const { ChatApiService } = await import(sourceUrl);
hooks.deregister();

function conversation() {
  return {
    id: crypto.randomUUID(),
    title: "Synthetic bootstrap fixture",
    createdAt: "2026-10-14T00:00:00.000Z",
    updatedAt: "2026-10-14T00:00:00.000Z",
  };
}

function fixture(t, response) {
  const calls = [];
  const request = async (route, init) => {
    calls.push({
      route,
      method: init?.method ?? "GET",
      body: init?.body,
    });
    return typeof response === "function" ? response(route, init) : response;
  };
  globalThis[injectionKey] = {
    RuntimeConfig: { remoteRelayEnabled: true, systemAudioEnabled: false },
    DeviceAllDayService: { captureForQuestion: async () => undefined },
    ProfileApiService: { profile: () => ({ timezone: "Asia/Bangkok" }) },
    ApiClientService: {
      requestLocal: async (route, init) => {
        const value = await request(route, init);
        if (!(value instanceof Response)) return value;
        const body = await value.json();
        if (!value.ok) throw new Error(body.error.message);
        return body;
      },
      requestLocalResponse: request,
    },
  };
  t.after(() => delete globalThis[injectionKey]);
  return { service: new ChatApiService(), calls };
}

function assertCanonicalListReads(calls, expectedCount) {
  assert.deepEqual(
    calls,
    Array.from({ length: expectedCount }, () => ({
      route: ApiRoutes.conversations,
      method: "GET",
      body: undefined,
    })),
  );
}

test("fresh Chat bootstrap lists canonical conversations with one GET", async (t) => {
  const expected = [conversation()];
  const { service, calls } = fixture(t, expected);
  assert.deepEqual(await service.listConversations(), expected);
  assertCanonicalListReads(calls, 1);
});

for (const status of [400, 401, 403, 404, 409, 413, 422]) {
  test(`chat submission HTTP ${status} is a definite rejection rather than an ambiguous pending request`, async (t) => {
    const { service } = fixture(
      t,
      new Response(
        JSON.stringify({
          error: { message: "Controlled rejected submission" },
        }),
        { status },
      ),
    );
    await assert.rejects(
      service.sendMessage(crypto.randomUUID(), "controlled", "msg_fixture"),
      (error) =>
        error.name === "ChatSubmissionRejectedError" &&
        error.message === "Controlled rejected submission",
    );
  });
}

for (const status of [408, 429, 500, 502, 503]) {
  test(`chat submission HTTP ${status} keeps an ambiguous outcome for safe idempotent retry`, async (t) => {
    const { service } = fixture(
      t,
      new Response(
        JSON.stringify({
          error: { message: "Controlled ambiguous submission" },
        }),
        { status },
      ),
    );
    await assert.rejects(
      service.sendMessage(crypto.randomUUID(), "controlled", "msg_fixture"),
      (error) => error.name !== "ChatSubmissionRejectedError",
    );
  });
}

test("chat submission success preserves the run metadata and supplied idempotency key", async (t) => {
  const expected = {
    runId: crypto.randomUUID(),
    messageId: crypto.randomUUID(),
    state: "accepted",
    replayed: false,
  };
  const conversationId = crypto.randomUUID();
  const { service, calls } = fixture(t, (_route, init) => {
    assert.equal(init.headers["Idempotency-Key"], "msg_existing_submission");
    return new Response(JSON.stringify(expected), { status: 201 });
  });
  assert.deepEqual(
    await service.sendMessage(
      conversationId,
      "controlled",
      "msg_existing_submission",
    ),
    expected,
  );
  assert.equal(calls.length, 1);
});

test("calendar chat attaches a fresh range snapshot using the profile timezone", async (t) => {
  const expected = {
    runId: crypto.randomUUID(),
    messageId: crypto.randomUUID(),
    state: "accepted",
    replayed: false,
  };
  const { service, calls } = fixture(
    t,
    new Response(JSON.stringify(expected), { status: 201 }),
  );
  const snapshot = { status: "unavailable", items: [] };
  globalThis[injectionKey].ProfileApiService.profile = () => ({
    timezone: "America/New_York",
  });
  globalThis[injectionKey].DeviceAllDayService.captureForQuestion = async (
    text,
    timezone,
  ) => {
    assert.equal(text, "สัปดาห์นี้มีวันหยุดอะไรมั้ย");
    assert.equal(timezone, "America/New_York");
    return snapshot;
  };
  await service.sendMessage(
    crypto.randomUUID(),
    "สัปดาห์นี้มีวันหยุดอะไรมั้ย",
    "calendar-fixture",
  );
  assert.deepEqual(JSON.parse(calls[0].body).calendarSnapshot, snapshot);
});

test("calendar session changes reject before the message is submitted", async (t) => {
  const { service, calls } = fixture(t, null);
  globalThis[injectionKey].DeviceAllDayService.captureForQuestion =
    async () => {
      throw Error("เซสชันเปลี่ยน");
    };
  await assert.rejects(
    service.sendMessage(crypto.randomUUID(), "วันหยุดวันนี้", "calendar-reset"),
    (error) => error.name === "ChatSubmissionRejectedError",
  );
  assert.equal(calls.length, 0);
});

test("lost transport and malformed success remain ambiguous submission outcomes", async (t) => {
  const failure = new Error("Controlled response lost after commit");
  const lost = fixture(t, () => {
    throw failure;
  });
  await assert.rejects(
    lost.service.sendMessage(crypto.randomUUID(), "controlled", "msg_fixture"),
    (error) => error === failure,
  );
  const malformed = fixture(t, new Response("{}", { status: 201 }));
  await assert.rejects(
    malformed.service.sendMessage(
      crypto.randomUUID(),
      "controlled",
      "msg_fixture",
    ),
    (error) => error.name !== "ChatSubmissionRejectedError",
  );
});

test("repeated and concurrent Chat lists perform only canonical GET requests", async (t) => {
  const expected = [conversation()];
  const { service, calls } = fixture(t, expected);
  await service.listConversations();
  await service.listConversations();
  const values = await Promise.all([
    service.listConversations(),
    service.listConversations(),
  ]);
  assert.deepEqual(values, [expected, expected]);
  assertCanonicalListReads(calls, 4);
});

test("empty canonical list remains empty without a bootstrap mutation", async (t) => {
  const { service, calls } = fixture(t, []);
  assert.deepEqual(await service.listConversations(), []);
  assertCanonicalListReads(calls, 1);
});

for (const [name, value] of [
  ["a non-array response", { conversations: [] }],
  ["an invalid conversation ID", [{ ...conversation(), id: "invalid" }]],
  [
    "unsupported conversation fields",
    [{ ...conversation(), ownerId: "extra" }],
  ],
  ["over 100 conversations", Array.from({ length: 101 }, conversation)],
]) {
  test(`Chat canonical list rejects ${name}`, async (t) => {
    const { service, calls } = fixture(t, value);
    await assert.rejects(service.listConversations());
    assertCanonicalListReads(calls, 1);
  });
}

test("canonical list failure propagates without an extra mutation or fallback", async (t) => {
  const failure = new Error("Synthetic canonical read failure.");
  const { service, calls } = fixture(t, () => {
    throw failure;
  });
  await assert.rejects(
    service.listConversations(),
    (error) => error === failure,
  );
  assertCanonicalListReads(calls, 1);
});

test("ordinary conversation deletion keeps its existing DELETE route and schema", async (t) => {
  const id = crypto.randomUUID();
  const expected = { success: true, id, deletedMemories: 0 };
  const { service, calls } = fixture(t, expected);
  assert.deepEqual(await service.deleteConversation(id), expected);
  assert.deepEqual(calls, [
    {
      route: `${ApiRoutes.conversations}/${id}`,
      method: "DELETE",
      body: undefined,
    },
  ]);
});

test("ordinary conversation deletion still rejects an invalid success response", async (t) => {
  const id = crypto.randomUUID();
  const { service, calls } = fixture(t, {
    success: true,
    id,
    deletedMemories: -1,
  });
  await assert.rejects(service.deleteConversation(id));
  assert.deepEqual(calls, [
    {
      route: `${ApiRoutes.conversations}/${id}`,
      method: "DELETE",
      body: undefined,
    },
  ]);
});

test("run status hydration reads the existing paired route with exact run and conversation scope", async (t) => {
  const id = crypto.randomUUID(),
    conversationId = crypto.randomUUID();
  const status = {
    id,
    conversationId,
    state: "cancelled",
    deadlineAt: "2026-10-14T00:10:00.000Z",
    errorCode: null,
    createdAt: "2026-10-14T00:00:00.000Z",
    updatedAt: "2026-10-14T00:00:01.000Z",
    terminalAt: "2026-10-14T00:00:01.000Z",
  };
  const value = fixture(t, (_route, init) => {
    assert.equal(init.cache, "no-store");
    return status;
  });
  assert.deepEqual(
    await value.service.getRunStatus(id, conversationId),
    status,
  );
  assert.deepEqual(value.calls, [
    { route: `${ApiRoutes.runs}/${id}`, method: "GET", body: undefined },
  ]);
});

test("run status hydration rejects mismatched identity and uncontracted payload", async (t) => {
  const id = crypto.randomUUID(),
    conversationId = crypto.randomUUID();
  const status = {
    id,
    conversationId,
    state: "cancelled",
    deadlineAt: "2026-10-14T00:10:00.000Z",
    errorCode: null,
    createdAt: "2026-10-14T00:00:00.000Z",
    updatedAt: "2026-10-14T00:00:01.000Z",
    terminalAt: "2026-10-14T00:00:01.000Z",
  };
  let response = status;
  const value = fixture(t, () => response);
  for (const change of [
    { id: crypto.randomUUID() },
    { conversationId: crypto.randomUUID() },
    { ownerId: crypto.randomUUID() },
    { state: "invented" },
  ]) {
    response = { ...status, ...change };
    await assert.rejects(value.service.getRunStatus(id, conversationId));
  }
});
