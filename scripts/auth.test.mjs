import assert from "node:assert/strict";
import test from "node:test";

const { SupabaseRequestAuthenticator } =
  await import("../apps/api/dist/auth/supabase-request-authenticator.js");
const { LocalSessionGuard } =
  await import("../apps/api/dist/local-auth/local-session.guard.js");
const { ServiceUnavailableException } = await import("@nestjs/common");

const validUser = {
  id: "e8ac0d49-6fb5-4f72-9c64-c9db1cb517af",
  aud: "authenticated",
  role: "authenticated",
  email: "user@example.test",
  email_confirmed_at: "2026-10-07T03:00:00.000Z",
  phone: "",
  app_metadata: { provider: "email", providers: ["email"] },
  user_metadata: {},
  identities: [],
  created_at: "2026-10-07T03:00:00.000Z",
  updated_at: "2026-10-07T03:00:00.000Z",
};

function withApiConfig(run) {
  const previousUrl = process.env.SUPABASE_URL;
  const previousKey = process.env.SUPABASE_PUBLISHABLE_KEY;
  process.env.SUPABASE_URL = "http://127.0.0.1:54321";
  process.env.SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test-only";
  return Promise.resolve()
    .then(run)
    .finally(() => {
      if (previousUrl === undefined) delete process.env.SUPABASE_URL;
      else process.env.SUPABASE_URL = previousUrl;
      if (previousKey === undefined)
        delete process.env.SUPABASE_PUBLISHABLE_KEY;
      else process.env.SUPABASE_PUBLISHABLE_KEY = previousKey;
    });
}

test("protected API requests reject missing and malformed bearer tokens", async () => {
  const authenticator = new SupabaseRequestAuthenticator();
  await assert.rejects(authenticator.authenticate(undefined), { status: 401 });
  await assert.rejects(authenticator.authenticate("Basic abc"), {
    status: 401,
  });
  await assert.rejects(authenticator.authenticate("Bearer a,b"), {
    status: 401,
  });
});

test("verified request client forwards the caller token for RLS queries", async () => {
  await withApiConfig(async () => {
    const originalFetch = globalThis.fetch;
    const requests = [];
    globalThis.fetch = async (input, init) => {
      const request =
        input instanceof Request ? input : new Request(input, init);
      requests.push(request);
      if (request.url.endsWith("/auth/v1/user")) {
        return Response.json(validUser);
      }
      if (request.url.includes("/rest/v1/profiles")) {
        return Response.json([]);
      }
      throw new Error(`Unexpected request URL: ${request.url}`);
    };

    try {
      const authenticator = new SupabaseRequestAuthenticator();
      const result = await authenticator.authenticate(
        "Bearer header.payload.signature",
      );
      const { data, error } = await result.supabase
        .from("profiles")
        .select("id");
      assert.equal(error, null);
      assert.deepEqual(data, []);
      assert.equal(result.user.id, validUser.id);
      assert.equal(requests.length, 2);
      assert.equal(
        requests[1].headers.get("authorization"),
        "Bearer header.payload.signature",
      );
      assert.equal(
        requests[1].headers.get("apikey"),
        "sb_publishable_test-only",
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

test("Auth rejection fails closed for invalid or forged token", async () => {
  await withApiConfig(async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      Response.json({ message: "invalid JWT" }, { status: 401 });
    try {
      const authenticator = new SupabaseRequestAuthenticator();
      await assert.rejects(
        authenticator.authenticate("Bearer forged.header.token"),
        { status: 401 },
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

test("Auth rejection fails closed for expired token", async () => {
  await withApiConfig(async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      Response.json({ message: "JWT expired" }, { status: 401 });
    try {
      const authenticator = new SupabaseRequestAuthenticator();
      await assert.rejects(
        authenticator.authenticate("Bearer expired.header.token"),
        { status: 401, message: "The access token is invalid or expired." },
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

test("Auth rejection fails closed for wrong-issuer or wrong-audience", async () => {
  await withApiConfig(async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      Response.json({ message: "JWT claims invalid" }, { status: 403 });
    try {
      const authenticator = new SupabaseRequestAuthenticator();
      await assert.rejects(
        authenticator.authenticate("Bearer wrong.claims.token"),
        { status: 401, message: "The access token is invalid or expired." },
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

test("device-session guard preserves Supabase Auth outages as retryable 503", async () => {
  const guard = new LocalSessionGuard(
    { validateAccessToken: () => null, getBoundOwnerId: () => null },
    {
      authenticate: async () => {
        throw new ServiceUnavailableException(
          "Supabase Auth could not be reached.",
        );
      },
    },
  );
  const context = {
    switchToHttp: () => ({
      getRequest: () => ({
        headers: { authorization: `Bearer ${"x".repeat(48)}` },
      }),
    }),
  };

  await assert.rejects(guard.canActivate(context), {
    status: 503,
    message: "Supabase Auth could not be reached.",
  });
});
