import assert from "node:assert/strict";
import test from "node:test";

import {
  dispatchSystemRelayRequest,
  isAllowedSystemPath,
  validateSystemRelayRequest,
} from "../src/relay-protocol.mjs";

const TOKEN = `eyJ${"a".repeat(54)}`;

function request(overrides = {}) {
  return {
    version: 1,
    method: "POST",
    path: "/device-sessions/pair",
    authorization: null,
    headers: {},
    body: JSON.stringify({
      deviceId: "00000000-0000-4000-8000-000000000001",
      code: "123456",
    }),
    ...overrides,
  };
}

test("System relay allowlist contains public app APIs and excludes internal/remote paths", () => {
  assert.equal(isAllowedSystemPath("/health"), true);
  assert.equal(isAllowedSystemPath("/device-sessions/refresh"), true);
  assert.equal(isAllowedSystemPath("/system-data/v1/profile"), true);
  assert.equal(
    isAllowedSystemPath(
      "/conversations/00000000-0000-4000-8000-000000000001/messages",
    ),
    true,
  );
  assert.equal(
    isAllowedSystemPath(
      "/conversations/00000000-0000-4000-8000-000000000001/active-run",
    ),
    true,
  );
  assert.equal(isAllowedSystemPath("/conversations/recovery/tombstones"), true);
  assert.equal(
    isAllowedSystemPath("/conversations/recovery/tombstones/replay"),
    true,
  );
  assert.equal(
    isAllowedSystemPath(
      "/conversations/recovery/tombstones/00000000-0000-4000-8000-000000000001/release",
    ),
    true,
  );
  assert.equal(
    isAllowedSystemPath("/runs/00000000-0000-4000-8000-000000000001/events"),
    true,
  );
  assert.equal(
    isAllowedSystemPath(
      "/runs/00000000-0000-4000-8000-000000000001/events/batch?afterSequence=12",
    ),
    true,
  );
  assert.equal(isAllowedSystemPath("/internal/rev4/execute-tool"), false);
  assert.equal(
    isAllowedSystemPath("/system-data/v1/files/../../internal"),
    false,
  );
  assert.equal(isAllowedSystemPath("/system-data/v1/profile"), true);
  assert.equal(
    isAllowedSystemPath("/system-data/v1/tasks?status=active&limit=3"),
    true,
  );
  assert.equal(
    isAllowedSystemPath(
      "/system-data/v1/events?start_at=2026-10-12T00%3A00%3A00%2B07%3A00&end_at=2026-10-19T00%3A00%3A00%2B07%3A00&limit=100",
    ),
    true,
  );
  assert.equal(isAllowedSystemPath("/system-data/v1/notes?limit=3"), true);
  assert.equal(
    isAllowedSystemPath("/system-data/v1/tasks/%2e%2e/notes"),
    false,
  );
  assert.equal(isAllowedSystemPath("//evil.example/tasks"), false);
  assert.equal(isAllowedSystemPath("http://evil.example/tasks"), false);
  assert.equal(isAllowedSystemPath("/tasks/%2e%2e/internal"), false);
});

test("request validation rejects arbitrary headers, malformed auth, and non-JSON body", () => {
  assert.equal(
    validateSystemRelayRequest(request()).path,
    "/device-sessions/pair",
  );
  assert.throws(
    () =>
      validateSystemRelayRequest(
        request({ headers: { Host: "evil.example" } }),
      ),
    /headers/i,
  );
  assert.throws(
    () => validateSystemRelayRequest(request({ authorization: "not-a-token" })),
    /request/i,
  );
  assert.throws(
    () => validateSystemRelayRequest(request({ body: "not json" })),
    /JSON/i,
  );
  assert.throws(
    () => validateSystemRelayRequest(request({ method: "GET" })),
    /GET/i,
  );
  assert.throws(
    () =>
      validateSystemRelayRequest(
        request({
          path: "/runs/00000000-0000-4000-8000-000000000001/events",
          headers: { "Last-Event-ID": "x" },
        }),
      ),
    /headers/i,
  );
});

test("dispatch pins requests to loopback and returns only bounded JSON", async () => {
  const seen = [];
  const result = await dispatchSystemRelayRequest(
    request({
      path: "/conversations",
      authorization: TOKEN,
      headers: { "Idempotency-Key": "msg_0123456789" },
      body: JSON.stringify({ title: "synthetic" }),
    }),
    {
      systemBaseUrl: "http://127.0.0.1:3000",
      signal: AbortSignal.timeout(2_000),
      fetchImpl: async (url, init) => {
        seen.push({ url: new URL(url), init });
        return new Response(JSON.stringify({ id: "synthetic-id" }), {
          status: 201,
          headers: { "Content-Type": "application/json; charset=utf-8" },
        });
      },
    },
  );
  assert.equal(seen[0].url.origin, "http://127.0.0.1:3000");
  assert.equal(seen[0].init.headers.get("authorization"), `Bearer ${TOKEN}`);
  assert.equal(seen[0].init.headers.get("idempotency-key"), "msg_0123456789");
  assert.deepEqual(result, {
    version: 1,
    status: 201,
    contentType: "application/json; charset=utf-8",
    body: JSON.stringify({ id: "synthetic-id" }),
  });

  await assert.rejects(
    dispatchSystemRelayRequest(request(), {
      systemBaseUrl: "http://192.168.1.15:3000",
      fetchImpl: async () => new Response("{}"),
    }),
    /loopback/i,
  );
});

test("dispatch rejects oversized responses and unsupported binary content", async () => {
  await assert.rejects(
    dispatchSystemRelayRequest(request(), {
      maxResponseBytes: 4,
      fetchImpl: async () =>
        new Response("12345", {
          headers: {
            "Content-Length": "5",
            "Content-Type": "application/json",
          },
        }),
    }),
    /too large/i,
  );
  await assert.rejects(
    dispatchSystemRelayRequest(request(), {
      fetchImpl: async () =>
        new Response(new Uint8Array([1, 2]), {
          headers: { "Content-Type": "audio/wav" },
        }),
    }),
    /content type/i,
  );
  let streamCancelled = false;
  await assert.rejects(
    dispatchSystemRelayRequest(request(), {
      fetchImpl: async () =>
        new Response(
          new ReadableStream({
            cancel() {
              streamCancelled = true;
            },
          }),
          { headers: { "Content-Type": "text/event-stream" } },
        ),
    }),
    /bounded cursor batches/i,
  );
  assert.equal(streamCancelled, true);
});

test("only exact audio chunk reads receive the larger bounded JSON response", async () => {
  const largeJson = JSON.stringify({ chunk: "a".repeat(700 * 1024) });
  const audioRequest = request({
    method: "GET",
    path: "/audio/00000000-0000-4000-8000-000000000001/chunks/0",
    body: null,
  });
  const audioResponse = await dispatchSystemRelayRequest(audioRequest, {
    fetchImpl: async () =>
      new Response(largeJson, {
        headers: { "Content-Type": "application/json" },
      }),
  });
  assert.equal(audioResponse.body.length, largeJson.length);

  await assert.rejects(
    dispatchSystemRelayRequest(
      request({ method: "GET", path: "/health", body: null }),
      {
        fetchImpl: async () =>
          new Response(largeJson, {
            headers: { "Content-Type": "application/json" },
          }),
      },
    ),
    /too large/i,
  );
  await assert.rejects(
    dispatchSystemRelayRequest(
      request({
        method: "GET",
        path: "/audio/00000000-0000-4000-8000-000000000001/chunks/0?x=1",
        body: null,
      }),
      {
        maxResponseBytes: 2 * 1024 * 1024,
        fetchImpl: async () =>
          new Response(largeJson, {
            headers: { "Content-Type": "application/json" },
          }),
      },
    ),
    /too large/i,
  );
  await assert.rejects(
    dispatchSystemRelayRequest(audioRequest, {
      fetchImpl: async () =>
        new Response(largeJson, {
          headers: { "Content-Type": "text/event-stream" },
        }),
    }),
    /bounded cursor batches/i,
  );
});
