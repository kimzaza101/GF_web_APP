import assert from "node:assert/strict";
import test from "node:test";

const { SupabaseRequestAuthenticator } =
  await import("../apps/api/dist/auth/supabase-request-authenticator.js");
const { OwnerSessionGuard } =
  await import("../apps/api/dist/auth/owner-session.guard.js");
const { SupabaseAuthGuard } =
  await import("../apps/api/dist/auth/supabase-auth.guard.js");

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

function jwtWithSession(sessionId) {
  const encode = (value) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "none" })}.${encode({ session_id: sessionId })}.${"s".repeat(43)}`;
}

test("owner-session guard admits only OWNER_USER_ID with a live Supabase session", async () => {
  const sessionId = "5b7f3c1e-2a4d-4c6b-8e9f-0a1b2c3d4e5f";
  const otherUser = {
    ...validUser,
    id: "11111111-1111-4111-8111-111111111111",
  };
  let user = validUser;
  let active = true;
  const checks = [];
  const guard = new OwnerSessionGuard(
    { authenticate: async () => ({ user, supabase: {} }) },
    {
      isSessionActive: async (...args) => {
        checks.push(args);
        return active;
      },
    },
  );
  const request = {
    headers: { authorization: `Bearer ${jwtWithSession(sessionId)}` },
  };
  const context = { switchToHttp: () => ({ getRequest: () => request }) };
  const previousOwner = process.env.OWNER_USER_ID;
  try {
    delete process.env.OWNER_USER_ID;
    await assert.rejects(guard.canActivate(context), { status: 503 });

    process.env.OWNER_USER_ID = validUser.id.toUpperCase();
    assert.equal(await guard.canActivate(context), true);
    assert.deepEqual(request.rev4Principal, {
      sessionId,
      userId: validUser.id,
      ownerId: validUser.id,
      deviceId: sessionId,
    });
    assert.deepEqual(checks.at(-1), [sessionId, validUser.id, sessionId]);

    active = false;
    await assert.rejects(guard.canActivate(context), { status: 401 });

    active = true;
    user = otherUser;
    await assert.rejects(guard.canActivate(context), { status: 401 });

    user = validUser;
    request.headers.authorization = `Bearer ${jwtWithSession("not-a-uuid")}`;
    await assert.rejects(guard.canActivate(context), { status: 401 });
  } finally {
    if (previousOwner === undefined) delete process.env.OWNER_USER_ID;
    else process.env.OWNER_USER_ID = previousOwner;
  }
});

test("legacy Supabase business routes are hidden in local mode and explicit in Supabase mode", async () => {
  const previousBackend = process.env.SYSTEM_DATA_BACKEND;
  let authCalls = 0;
  const guard = new SupabaseAuthGuard({
    authenticate: async () => {
      authCalls += 1;
      return { user: validUser, supabase: {} };
    },
  });
  const request = { headers: { authorization: "Bearer verified-fixture" } };
  const context = {
    switchToHttp: () => ({ getRequest: () => request }),
  };
  try {
    delete process.env.SYSTEM_DATA_BACKEND;
    await assert.rejects(guard.canActivate(context), { status: 404 });
    process.env.SYSTEM_DATA_BACKEND = "local";
    await assert.rejects(guard.canActivate(context), { status: 404 });
    assert.equal(authCalls, 0);

    process.env.SYSTEM_DATA_BACKEND = "supabase";
    assert.equal(await guard.canActivate(context), true);
    assert.equal(request.authUser.id, validUser.id);
    assert.equal(authCalls, 1);

    process.env.SYSTEM_DATA_BACKEND = "unsafe";
    await assert.rejects(guard.canActivate(context), { status: 503 });
    assert.equal(authCalls, 1);
  } finally {
    if (previousBackend === undefined) delete process.env.SYSTEM_DATA_BACKEND;
    else process.env.SYSTEM_DATA_BACKEND = previousBackend;
  }
});
