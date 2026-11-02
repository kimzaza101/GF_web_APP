import assert from "node:assert/strict";
import test from "node:test";

const {
  probeSystemConnectivity,
  waitForSystemHealth,
  DIRECT_CONNECTIVITY_TIMEOUT_MS,
  SYSTEM_WAKE_DEADLINE_MS,
} = await import("../apps/client/src/app/core/system-connectivity-probe.ts");
const { localApiErrorMessage } =
  await import("../apps/client/src/app/core/local-api-error.mjs");

const checkedAt = "2026-10-10T12:00:00.000Z";
const fixedNow = () => new Date(checkedAt);
const healthyResponse = (status = 200) =>
  new Response(
    JSON.stringify({ status: "ok", service: "api", timestamp: checkedAt }),
    {
      status,
      headers: { "content-type": "application/json" },
    },
  );

function options(overrides = {}) {
  return {
    apiBaseUrl: "https://secretary.example.ts.net/api",
    isOnline: () => true,
    now: fixedNow,
    ...overrides,
  };
}

test("connectivity probe reports offline without contacting the API", async () => {
  let requests = 0;
  const result = await probeSystemConnectivity(
    options({
      isOnline: () => false,
      fetchImpl: async () => {
        requests += 1;
        throw new Error("must not fetch while offline");
      },
    }),
  );

  assert.deepEqual(result, { state: "offline", checkedAt });
  assert.equal(requests, 0);
});

test("connectivity probe requests only the unauthenticated API health endpoint", async () => {
  let invocation;
  const result = await probeSystemConnectivity(
    options({
      fetchImpl: async (...args) => {
        invocation = args;
        return healthyResponse();
      },
    }),
  );

  assert.deepEqual(result, { state: "online", checkedAt });
  assert.equal(
    invocation[0].href,
    "https://secretary.example.ts.net/api/health",
  );
  assert.equal(invocation[1].method, "GET");
  assert.equal(invocation[1].cache, "no-store");
  assert.equal(invocation[1].headers, undefined);
  assert.ok(invocation[1].signal instanceof AbortSignal);
});

test("connectivity probe reports non-healthy responses and malformed health bodies", async () => {
  const unhealthy = await probeSystemConnectivity(
    options({ fetchImpl: async () => healthyResponse(503) }),
  );
  const malformed = await probeSystemConnectivity(
    options({
      fetchImpl: async () =>
        new Response(JSON.stringify({ status: "ok", service: "gateway" }), {
          status: 200,
        }),
    }),
  );

  assert.deepEqual(unhealthy, { state: "api-unreachable", checkedAt });
  assert.deepEqual(malformed, { state: "api-unreachable", checkedAt });
});

test("API error messages come from the System error body or fall back", () => {
  assert.equal(
    localApiErrorMessage(
      { error: { message: "A different server error." } },
      "fallback",
    ),
    "A different server error.",
  );
  assert.equal(localApiErrorMessage(null, "fallback"), "fallback");
});

test("connectivity probe records the check time after fetch failures and clears timeout", async () => {
  const cleared = [];
  const result = await probeSystemConnectivity(
    options({
      fetchImpl: async () => {
        throw new Error("private network details must not escape");
      },
      setTimeoutImpl: () => 17,
      clearTimeoutImpl: (handle) => cleared.push(handle),
    }),
  );

  assert.deepEqual(result, { state: "api-unreachable", checkedAt });
  assert.deepEqual(cleared, [17]);
});

test("connectivity probe uses the final network state when connectivity drops in flight", async () => {
  let online = true;
  let resolveFetch;
  const pendingResponse = new Promise((resolve) => {
    resolveFetch = resolve;
  });
  const probe = probeSystemConnectivity(
    options({
      isOnline: () => online,
      fetchImpl: () => pendingResponse,
    }),
  );

  online = false;
  resolveFetch(healthyResponse());
  assert.deepEqual(await probe, { state: "offline", checkedAt });
});

test("connectivity probe maps timeout aborts to API-unreachable and records check time", async () => {
  const result = await probeSystemConnectivity(
    options({
      fetchImpl: async (_url, { signal }) => {
        if (signal.aborted) throw new DOMException("aborted", "AbortError");
        return healthyResponse();
      },
      setTimeoutImpl: (callback) => {
        callback();
        return 23;
      },
      clearTimeoutImpl: () => {},
    }),
  );

  assert.deepEqual(result, { state: "api-unreachable", checkedAt });
});

test("waking a sleeping System polls health until it answers", async () => {
  assert.equal(DIRECT_CONNECTIVITY_TIMEOUT_MS, 5_000);
  assert.equal(SYSTEM_WAKE_DEADLINE_MS, 120_000);
  let clock = 0;
  let requests = 0;
  let waitingCalls = 0;
  const sleeps = [];
  const result = await waitForSystemHealth(
    options({
      now: () => new Date(Date.parse(checkedAt) + clock),
      fetchImpl: async () => {
        requests += 1;
        return requests < 3 ? healthyResponse(502) : healthyResponse();
      },
      onWaiting: () => {
        waitingCalls += 1;
      },
      sleep: async (milliseconds) => {
        sleeps.push(milliseconds);
        clock += milliseconds;
      },
    }),
  );

  assert.equal(result.state, "online");
  assert.equal(requests, 3);
  assert.equal(waitingCalls, 1);
  assert.deepEqual(sleeps, [3_000, 3_000]);
});

test("waking gives up at the deadline and stops at once when offline", async () => {
  let clock = 0;
  let requests = 0;
  const unreachable = await waitForSystemHealth(
    options({
      now: () => new Date(Date.parse(checkedAt) + clock),
      deadlineMs: 10_000,
      fetchImpl: async () => {
        requests += 1;
        throw new TypeError("sleeping");
      },
      sleep: async (milliseconds) => {
        clock += milliseconds;
      },
    }),
  );
  assert.equal(unreachable.state, "api-unreachable");
  assert.equal(requests, 4);

  const offline = await waitForSystemHealth(
    options({
      isOnline: () => false,
      sleep: async () => assert.fail("must not wait while offline"),
    }),
  );
  assert.equal(offline.state, "offline");
});
