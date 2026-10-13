import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import test from "node:test";

import {
  cancelRunForResourceReserve,
  requestJson,
} from "./rev4-p08-live-local-smoke.mjs";

test("resource-guard cancellation posts to the run endpoint and records only status", async (t) => {
  let observedRequest;
  const server = createServer((request, response) => {
    observedRequest = {
      method: request.method,
      path: request.url,
      authorization: request.headers.authorization,
    };
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ privateReceipt: "must-not-be-copied" }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const { port } = server.address();
  const result = await cancelRunForResourceReserve(
    `http://127.0.0.1:${port}/runs/status`,
    "synthetic-run-id",
    { authorization: "Bearer synthetic-test-token" },
  );

  assert.deepEqual(observedRequest, {
    method: "POST",
    path: "/runs/synthetic-run-id/cancel",
    authorization: "Bearer synthetic-test-token",
  });
  assert.deepEqual(result, { attempted: true, status: 200 });
});

test("resource-guard cancellation failure captures no message or response body", async () => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw Object.assign(new Error("synthetic private detail"), {
      name: "SyntheticNetworkError",
    });
  };
  try {
    const result = await cancelRunForResourceReserve(
      "http://127.0.0.1:3002/runs/status",
      "synthetic-run-id",
      { authorization: "Bearer synthetic-test-token" },
    );

    assert.deepEqual(result, {
      attempted: true,
      status: null,
      errorName: "SyntheticNetworkError",
    });
    assert.equal(
      JSON.stringify(result).includes("synthetic private detail"),
      false,
    );
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("resource reserve from run polling triggers cancellation before rethrow", async () => {
  const previousFetch = globalThis.fetch;
  const observedRequests = [];
  const reserveError = Object.assign(new Error("synthetic reserve trip"), {
    code: "LIVE_RESOURCE_RESERVE",
  });
  globalThis.fetch = async (url, options = {}) => {
    const method = options.method ?? "GET";
    observedRequests.push({ url: String(url), method });
    if (method === "GET") {
      return new Response(JSON.stringify({ runId: "synthetic-run-id" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(null, { status: 204 });
  };
  try {
    await assert.rejects(
      () =>
        requestJson(
          "http://127.0.0.1:3102/runs/synthetic-run-id",
          { headers: { authorization: "Bearer synthetic-test-token" } },
          {
            runtimeMonitorUrl: "http://127.0.0.1:11435",
            sampleRuntime: async () => {
              throw reserveError;
            },
          },
        ),
      (error) => error === reserveError,
    );

    assert.equal(reserveError.cancellation?.status, 204);
    assert.deepEqual(observedRequests, [
      {
        url: "http://127.0.0.1:3102/runs/synthetic-run-id",
        method: "GET",
      },
      {
        url: "http://127.0.0.1:3102/runs/synthetic-run-id/cancel",
        method: "POST",
      },
    ]);
  } finally {
    globalThis.fetch = previousFetch;
  }
});
