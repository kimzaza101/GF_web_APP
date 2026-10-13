import assert from "node:assert/strict";
import test from "node:test";

const {
  probeSystemConnectivity,
  DIRECT_CONNECTIVITY_TIMEOUT_MS,
  RELAY_CONNECTIVITY_TIMEOUT_MS,
} = await import("../apps/client/src/app/core/system-connectivity-probe.ts");
const { localApiErrorMessage, recoverRejectedDeviceSession } =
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

test("relay connectivity allows queued PC health checks more time than direct API checks", async () => {
  assert.equal(DIRECT_CONNECTIVITY_TIMEOUT_MS, 5_000);
  assert.equal(RELAY_CONNECTIVITY_TIMEOUT_MS, 20_000);

  let capturedTimeoutMs = null;
  const result = await probeSystemConnectivity(
    options({
      timeoutMs: RELAY_CONNECTIVITY_TIMEOUT_MS,
      fetchImpl: async () => healthyResponse(),
      setTimeoutImpl: (_callback, timeoutMs) => {
        capturedTimeoutMs = timeoutMs;
        return 42;
      },
    }),
  );

  assert.deepEqual(result, { state: "online", checkedAt });
  assert.equal(capturedTimeoutMs, 20_000);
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

test("connectivity probe distinguishes a missing paired-device session", async () => {
  const result = await probeSystemConnectivity(
    options({
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            error: { message: "A valid device session is required." },
          }),
          { status: 401, headers: { "content-type": "application/json" } },
        ),
    }),
  );

  assert.deepEqual(result, { state: "pairing-required", checkedAt });
  assert.equal(
    localApiErrorMessage(
      { error: { message: "A valid device session is required." } },
      "fallback",
    ),
    "เว็บนี้ยังไม่ได้จับคู่กับเครื่องหลัก ไปที่ตั้งค่าเพื่อจับคู่อุปกรณ์ก่อน",
  );
  assert.equal(
    localApiErrorMessage(
      { error: { message: "A different server error." } },
      "fallback",
    ),
    "A different server error.",
  );
});

test("an API-rejected device access token rotates once and retries the request", async () => {
  const seenTokens = [];
  let clearCount = 0;
  const response = await recoverRejectedDeviceSession(
    new Response(
      JSON.stringify({
        error: { message: "A valid device session is required." },
      }),
      { status: 401 },
    ),
    "rejected-access-token",
    {
      refreshAccessToken: async (token) => {
        assert.equal(token, "rejected-access-token");
        return "rotated-access-token";
      },
      retryRequest: async (token) => {
        seenTokens.push(token);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
      clearSession: () => {
        clearCount += 1;
      },
    },
  );

  assert.equal(response.status, 200);
  assert.deepEqual(seenTokens, ["rotated-access-token"]);
  assert.equal(clearCount, 0);
});

test("an expired or revoked refresh token clears local pairing after rejection", async () => {
  let clearCount = 0;
  const rejected = new Response(
    JSON.stringify({
      error: { message: "A valid device session is required." },
    }),
    { status: 401 },
  );
  const response = await recoverRejectedDeviceSession(
    rejected,
    "rejected-access-token",
    {
      refreshAccessToken: async () => null,
      retryRequest: async () => {
        assert.fail("request must not retry without a new token");
      },
      clearSession: () => {
        clearCount += 1;
      },
    },
  );

  assert.equal(response, rejected);
  assert.equal(clearCount, 1);
});

test("a second server rejection clears a session that could not be recovered", async () => {
  let clearCount = 0;
  const response = await recoverRejectedDeviceSession(
    new Response(
      JSON.stringify({
        error: { message: "A valid device session is required." },
      }),
      { status: 401 },
    ),
    "rejected-access-token",
    {
      refreshAccessToken: async () => "rotated-access-token",
      retryRequest: async () =>
        new Response(
          JSON.stringify({
            error: { message: "A valid device session is required." },
          }),
          { status: 401 },
        ),
      clearSession: () => {
        clearCount += 1;
      },
    },
  );

  assert.equal(response.status, 401);
  assert.equal(clearCount, 1);
});

test("unrelated authorization failures do not clear device pairing", async () => {
  let clearCount = 0;
  let refreshCount = 0;
  const response = new Response(
    JSON.stringify({ error: { message: "Owner permission is required." } }),
    { status: 403 },
  );
  const result = await recoverRejectedDeviceSession(response, "access-token", {
    refreshAccessToken: async () => {
      refreshCount += 1;
      return "rotated-access-token";
    },
    retryRequest: async () => {
      assert.fail("unrelated authorization errors must not retry");
    },
    clearSession: () => {
      clearCount += 1;
    },
  });

  assert.equal(result, response);
  assert.equal(refreshCount, 0);
  assert.equal(clearCount, 0);
});

test("a refresh transport failure preserves the paired session", async () => {
  let clearCount = 0;
  await assert.rejects(
    recoverRejectedDeviceSession(
      new Response(
        JSON.stringify({
          error: { message: "A valid device session is required." },
        }),
        { status: 401 },
      ),
      "rejected-access-token",
      {
        refreshAccessToken: async () => {
          throw new Error("network unavailable");
        },
        retryRequest: async () => {
          assert.fail("request must not retry without a refreshed token");
        },
        clearSession: () => {
          clearCount += 1;
        },
      },
    ),
    /network unavailable/u,
  );
  assert.equal(clearCount, 0);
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
