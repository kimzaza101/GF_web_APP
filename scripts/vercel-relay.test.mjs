import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  handleRelayClientKeyRequest,
  handleRelayPcKeyRequest,
  handleRelayRequest,
} from "../api/_lib/relay.js";

const NOW = Date.parse("2026-10-11T09:30:00.000Z");
const OWNER_ID = "a1b2c3d4-e5f6-4789-8abc-0123456789ab";
const REQUEST_ID = "a1b2c3d4-e5f6-4789-8abc-0123456789ac";
const DEVICE_ID = "a1b2c3d4-e5f6-4789-8abc-0123456789ad";
const CLIENT_PUBLIC_KEY = "A".repeat(43);
const AUTH_TOKEN = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyIn0.signature";
const ENV = {
  SUPABASE_URL: "https://relay-project.example.invalid",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test-key",
  SUPABASE_SERVICE_ROLE_KEY: "service-role-test-secret",
  PC_RELAY_KEY_ID: "pc-key-01",
  PC_RELAY_DEVICE_ID: "a1b2c3d4-e5f6-4789-8abc-0123456789ae",
  RELAY_ALLOWED_ORIGINS: "https://client.example.invalid,capacitor://localhost",
};
const RELAY_MIGRATION = readFileSync(
  new URL(
    "../infra/supabase/migrations/20261011163000_ai_relay_encrypted_jobs.sql",
    import.meta.url,
  ),
  "utf8",
);
const RELAY_CLAIM_MIGRATION = readFileSync(
  new URL(
    "../infra/supabase/migrations/20261011170000_ai_relay_worker_claim_scope.sql",
    import.meta.url,
  ),
  "utf8",
);
const AUDIO_RELAY_MIGRATION = readFileSync(
  new URL(
    "../infra/supabase/migrations/20261012141831_relay_audio_chunk_response_bound.sql",
    import.meta.url,
  ),
  "utf8",
);

test("relay worker policy uses its dedicated Auth claim", () => {
  assert.match(
    RELAY_CLAIM_MIGRATION,
    /auth\.jwt\(\)\s*->\s*'app_metadata'\s*->>\s*'ai_relay_worker'/iu,
  );
  assert.doesNotMatch(
    RELAY_CLAIM_MIGRATION,
    /app_metadata'\s*->>\s*'ai_queue_worker'/iu,
  );
  assert.match(
    RELAY_CLAIM_MIGRATION,
    /grant execute on function public\.ai_relay_is_worker\(\) to authenticated/iu,
  );
});

test("Supabase encrypted relay migration keeps worker RPCs invoker-scoped behind RLS", () => {
  for (const table of ["ai_relay_client_keys", "ai_relay_jobs"]) {
    assert.match(
      RELAY_MIGRATION,
      new RegExp(
        `alter table public\\.${table} enable row level security;`,
        "u",
      ),
    );
    assert.match(
      RELAY_MIGRATION,
      new RegExp(
        `revoke all on table public\\.${table} from public, anon, authenticated, service_role;`,
        "u",
      ),
    );
  }

  for (const functionName of [
    "ai_relay_claim_job",
    "ai_relay_renew_job",
    "ai_relay_complete_job",
  ]) {
    const definition = new RegExp(
      `create or replace function public\\.${functionName}\\([\\s\\S]*?\\$\\$;`,
      "u",
    ).exec(RELAY_MIGRATION)?.[0];
    assert.ok(definition, `${functionName} definition exists`);
    assert.match(definition, /security invoker/iu);
    assert.doesNotMatch(definition, /security definer/iu);
    assert.match(definition, /if not public\.ai_relay_is_worker\(\) then/iu);
    assert.match(
      RELAY_MIGRATION,
      new RegExp(`grant execute on function public\\.${functionName}\\(`, "u"),
    );
  }

  assert.match(
    RELAY_MIGRATION,
    /create policy ai_relay_worker_jobs_select[\s\S]*?using \(public\.ai_relay_is_worker\(\)\)/iu,
  );
  assert.match(
    RELAY_MIGRATION,
    /create policy ai_relay_worker_jobs_update[\s\S]*?with check \(public\.ai_relay_is_worker\(\)\)/iu,
  );
  assert.match(
    RELAY_MIGRATION,
    /create policy ai_relay_worker_client_keys_select[\s\S]*?using \(public\.ai_relay_is_worker\(\)\)/iu,
  );
});

test("audio relay migration changes only the bounded completion response limits", () => {
  const functionPattern =
    /create or replace function public\.ai_relay_complete_job\([\s\S]*?\n\$\$;/u;
  const original = functionPattern.exec(RELAY_MIGRATION)?.[0];
  const updated = functionPattern.exec(AUDIO_RELAY_MIGRATION)?.[0];
  assert.ok(original);
  assert.ok(updated);
  assert.match(updated, /security invoker/iu);
  assert.match(updated, /public\.ai_relay_is_worker\(\)/iu);
  assert.equal(
    updated,
    original
      .replace(
        "length(coalesce(p_response_envelope ->> 'ciphertext', '')) > 122880",
        "length(coalesce(p_response_envelope ->> 'ciphertext', '')) > 1048576",
      )
      .replace(
        "octet_length(p_response_envelope::text) > 131072",
        "octet_length(p_response_envelope::text) > 1114112",
      ),
  );
  assert.doesNotMatch(AUDIO_RELAY_MIGRATION, /security definer/iu);
});

function encryptedEnvelope(recipientKeyId = "pc-key-01") {
  return {
    version: 1,
    suite: {
      kem: "DHKEM(X25519,HKDF-SHA256)",
      kdf: "HKDF-SHA256",
      aead: "AES-256-GCM",
      mode: "base",
    },
    recipient_key_id: recipientKeyId,
    enc: "AAECAwQFBgcICQoLDA0ODw",
    ciphertext: "c2VhbGVkLXRlc3QtY2lwaGVydGV4dA",
  };
}

function enqueueBody(overrides = {}) {
  return {
    version: 1,
    requestId: REQUEST_ID,
    deviceId: DEVICE_ID,
    clientKeyId: "client-key-01",
    pcKeyId: "pc-key-01",
    expiresAt: new Date(NOW + 5 * 60_000).toISOString(),
    envelope: encryptedEnvelope(),
    ...overrides,
  };
}

function responseMock() {
  return {
    statusCode: 0,
    headers: {},
    body: "",
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value;
    },
    end(value = "") {
      this.body = value;
    },
    json() {
      return this.body ? JSON.parse(this.body) : null;
    },
  };
}

function authorizedUserResponse() {
  return new Response(JSON.stringify({ id: OWNER_ID }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function request(method, body, url = "/api/relay/jobs") {
  return {
    method,
    url,
    body,
    headers: {
      origin: "https://client.example.invalid",
      authorization: `Bearer ${AUTH_TOKEN}`,
    },
  };
}

test("enqueue verifies Supabase identity and sends only bounded ciphertext plus server-derived owner", async () => {
  const calls = [];
  const res = responseMock();
  const fetchImpl = async (url, init) => {
    const parsed = new URL(url);
    calls.push({ url: parsed, init });
    if (parsed.pathname === "/auth/v1/user") return authorizedUserResponse();
    assert.equal(parsed.pathname, "/rest/v1/rpc/ai_relay_enqueue");
    assert.equal(
      init.headers.authorization,
      `Bearer ${ENV.SUPABASE_SERVICE_ROLE_KEY}`,
    );
    assert.equal(init.headers["x-verified-user-token"], undefined);
    return new Response(
      JSON.stringify({
        request_id: REQUEST_ID,
        status: "queued",
        expires_at: enqueueBody().expiresAt,
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };

  await handleRelayRequest(request("POST", enqueueBody()), res, {
    env: ENV,
    fetchImpl,
    now: () => NOW,
  });

  assert.equal(res.statusCode, 202, res.body);
  assert.deepEqual(res.json(), {
    requestId: REQUEST_ID,
    status: "queued",
    expiresAt: enqueueBody().expiresAt,
  });
  assert.equal(res.headers["cache-control"], "no-store, max-age=0");
  assert.equal(
    res.headers["access-control-allow-origin"],
    "https://client.example.invalid",
  );
  assert.equal(calls.length, 2);
  const rpcArgs = JSON.parse(calls[1].init.body);
  const { p_request_hash: requestHash, ...rpcArgsWithoutHash } = rpcArgs;
  assert.deepEqual(rpcArgsWithoutHash, {
    p_owner_id: OWNER_ID,
    p_request_id: REQUEST_ID,
    p_device_id: DEVICE_ID,
    p_client_key_id: "client-key-01",
    p_pc_key_id: "pc-key-01",
    p_expires_at: enqueueBody().expiresAt,
    p_envelope: encryptedEnvelope(),
  });
  assert.equal(
    requestHash,
    createHash("sha256")
      .update(
        JSON.stringify({
          device_id: DEVICE_ID,
          client_key_id: "client-key-01",
          pc_key_id: "pc-key-01",
          expires_at: enqueueBody().expiresAt,
          envelope: encryptedEnvelope(),
        }),
      )
      .digest("hex"),
  );
});

test("rejects disallowed origins before contacting Supabase", async () => {
  const res = responseMock();
  let fetchCalls = 0;
  await handleRelayRequest(
    {
      ...request("POST", enqueueBody()),
      headers: {
        ...request("POST", enqueueBody()).headers,
        origin: "https://attacker.invalid",
      },
    },
    res,
    {
      env: ENV,
      fetchImpl: async () => {
        fetchCalls += 1;
      },
    },
  );
  assert.equal(res.statusCode, 403);
  assert.deepEqual(res.json(), { error: { code: "origin_not_allowed" } });
  assert.equal(fetchCalls, 0);
});

test("allows Capacitor HTTPS localhost preflights for mobile relay pairing", async () => {
  for (const [url, handler] of [
    ["/api/relay/pc-key", handleRelayPcKeyRequest],
    ["/api/relay/client-keys", handleRelayClientKeyRequest],
    ["/api/relay/jobs", handleRelayRequest],
  ]) {
    const res = responseMock();
    let fetchCalls = 0;
    await handler(
      {
        method: "OPTIONS",
        url,
        headers: {
          origin: "https://localhost",
          "access-control-request-method": "POST",
          "access-control-request-headers": "authorization,content-type",
        },
      },
      res,
      {
        env: ENV,
        fetchImpl: async () => {
          fetchCalls += 1;
          return authorizedUserResponse();
        },
      },
    );

    assert.equal(res.statusCode, 204, `${url} preflight status`);
    assert.equal(
      res.headers["access-control-allow-origin"],
      "https://localhost",
    );
    assert.equal(
      res.headers["access-control-allow-methods"],
      "GET, POST, DELETE, OPTIONS",
    );
    assert.equal(
      res.headers["access-control-allow-headers"],
      "Authorization, Content-Type, Idempotency-Key",
    );
    assert.equal(fetchCalls, 0, "preflight must not contact Supabase");
  }
});

test("rejects plaintext, additional fields, and wrong HPKE recipients", async () => {
  for (const body of [
    { ...enqueueBody(), plaintext: "never allowed" },
    { ...enqueueBody(), envelope: { message: "plaintext" } },
    { ...enqueueBody(), envelope: encryptedEnvelope("other-pc-key") },
  ]) {
    const res = responseMock();
    let fetchCalls = 0;
    await handleRelayRequest(request("POST", body), res, {
      env: ENV,
      fetchImpl: async () => {
        fetchCalls += 1;
        return authorizedUserResponse();
      },
      now: () => NOW,
    });
    assert.equal(res.statusCode, 400);
    assert.equal(
      fetchCalls,
      1,
      "only the Supabase token verification should run",
    );
  }
});

test("rejects expired and overlong relay deadlines", async () => {
  for (const expiresAt of [
    new Date(NOW).toISOString(),
    new Date(NOW + 10 * 60_000 + 1).toISOString(),
  ]) {
    const res = responseMock();
    await handleRelayRequest(request("POST", enqueueBody({ expiresAt })), res, {
      env: ENV,
      fetchImpl: async (url) =>
        new URL(url).pathname === "/auth/v1/user"
          ? authorizedUserResponse()
          : new Response("{}", { status: 200 }),
      now: () => NOW,
    });
    assert.equal(res.statusCode, 400);
  }
});

test("uses the authenticated owner's scope for result polling", async () => {
  const res = responseMock();
  const calls = [];
  await handleRelayRequest(
    request("GET", undefined, `/api/relay/jobs?requestId=${REQUEST_ID}`),
    res,
    {
      env: ENV,
      fetchImpl: async (url, init) => {
        const parsed = new URL(url);
        if (parsed.pathname === "/auth/v1/user")
          return authorizedUserResponse();
        calls.push({ parsed, init });
        return new Response(
          JSON.stringify({ request_id: REQUEST_ID, status: "processing" }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
    },
  );
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { requestId: REQUEST_ID, status: "processing" });
  assert.equal(calls[0].parsed.pathname, "/rest/v1/rpc/ai_relay_poll");
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    p_owner_id: OWNER_ID,
    p_request_id: REQUEST_ID,
  });
});

test("poll accepts a bounded large encrypted result while enqueue keeps the original cap", async () => {
  const ciphertext = "A".repeat(1_000_000);
  const largeReceipt = {
    request_id: REQUEST_ID,
    status: "succeeded",
    response_envelope: {
      ...encryptedEnvelope(),
      ciphertext,
    },
  };
  const res = responseMock();
  await handleRelayRequest(
    request("GET", undefined, `/api/relay/jobs?requestId=${REQUEST_ID}`),
    res,
    {
      env: ENV,
      fetchImpl: async (url) =>
        new URL(url).pathname === "/auth/v1/user"
          ? authorizedUserResponse()
          : new Response(JSON.stringify(largeReceipt), {
              status: 200,
              headers: { "content-type": "application/json" },
            }),
    },
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().envelope.ciphertext.length, ciphertext.length);

  const oversizedReceipt = responseMock();
  await handleRelayRequest(
    request("GET", undefined, `/api/relay/jobs?requestId=${REQUEST_ID}`),
    oversizedReceipt,
    {
      env: ENV,
      fetchImpl: async (url) =>
        new URL(url).pathname === "/auth/v1/user"
          ? authorizedUserResponse()
          : new Response(
              JSON.stringify({
                ...largeReceipt,
                response_envelope: {
                  ...largeReceipt.response_envelope,
                  ciphertext: "A".repeat(1024 * 1024 + 1),
                },
              }),
              { status: 200, headers: { "content-type": "application/json" } },
            ),
    },
  );
  assert.equal(oversizedReceipt.statusCode, 404);

  let enqueueRpcCalls = 0;
  const oversizedEnqueue = responseMock();
  await handleRelayRequest(
    request(
      "POST",
      enqueueBody({
        envelope: {
          ...encryptedEnvelope(),
          ciphertext: "A".repeat(120 * 1024 + 1),
        },
      }),
    ),
    oversizedEnqueue,
    {
      env: ENV,
      fetchImpl: async (url) => {
        if (new URL(url).pathname === "/auth/v1/user")
          return authorizedUserResponse();
        enqueueRpcCalls += 1;
        return new Response("{}", { status: 200 });
      },
      now: () => NOW,
    },
  );
  assert.equal(oversizedEnqueue.statusCode, 400);
  assert.equal(enqueueRpcCalls, 0);
});

test("fails closed when hosted relay credentials are not configured", async () => {
  const res = responseMock();
  await handleRelayRequest(request("POST", enqueueBody()), res, {
    env: { RELAY_ALLOWED_ORIGINS: ENV.RELAY_ALLOWED_ORIGINS },
    fetchImpl: async () =>
      assert.fail("unconfigured relay must not call the network"),
  });
  assert.equal(res.statusCode, 503);
  assert.deepEqual(res.json(), { error: { code: "relay_not_configured" } });
});

test("registers and revokes only keys scoped to the verified Supabase owner", async () => {
  const registerRes = responseMock();
  const registerCalls = [];
  await handleRelayClientKeyRequest(
    request("POST", {
      version: 1,
      deviceId: DEVICE_ID,
      keyId: "client-key-01",
      publicKey: CLIENT_PUBLIC_KEY,
    }),
    registerRes,
    {
      env: ENV,
      fetchImpl: async (url, init) => {
        const parsed = new URL(url);
        if (parsed.pathname === "/auth/v1/user")
          return authorizedUserResponse();
        registerCalls.push({ parsed, init });
        return new Response(
          JSON.stringify({
            device_id: DEVICE_ID,
            key_id: "client-key-01",
            status: "active",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
    },
  );
  assert.equal(registerRes.statusCode, 200);
  assert.deepEqual(registerRes.json(), {
    deviceId: DEVICE_ID,
    keyId: "client-key-01",
    status: "active",
  });
  assert.equal(
    registerCalls[0].parsed.pathname,
    "/rest/v1/rpc/ai_relay_register_client_key",
  );
  assert.deepEqual(JSON.parse(registerCalls[0].init.body), {
    p_owner_id: OWNER_ID,
    p_device_id: DEVICE_ID,
    p_key_id: "client-key-01",
    p_public_key: CLIENT_PUBLIC_KEY,
  });

  const revokeRes = responseMock();
  const revokeCalls = [];
  await handleRelayClientKeyRequest(
    request(
      "DELETE",
      undefined,
      `/api/relay/client-keys?deviceId=${DEVICE_ID}&keyId=client-key-01`,
    ),
    revokeRes,
    {
      env: ENV,
      fetchImpl: async (url, init) => {
        const parsed = new URL(url);
        if (parsed.pathname === "/auth/v1/user")
          return authorizedUserResponse();
        revokeCalls.push({ parsed, init });
        return new Response(JSON.stringify({ revoked: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    },
  );
  assert.equal(revokeRes.statusCode, 200);
  assert.deepEqual(revokeRes.json(), { revoked: true });
  assert.equal(
    revokeCalls[0].parsed.pathname,
    "/rest/v1/rpc/ai_relay_revoke_client_key",
  );
  assert.deepEqual(JSON.parse(revokeCalls[0].init.body), {
    p_owner_id: OWNER_ID,
    p_device_id: DEVICE_ID,
    p_key_id: "client-key-01",
  });
});

test("publishes only the configured HPKE PC public key to authenticated clients", async () => {
  const res = responseMock();
  await handleRelayPcKeyRequest(
    request("GET", undefined, "/api/relay/pc-key"),
    res,
    {
      env: { ...ENV, PC_RELAY_PUBLIC_KEY: "B".repeat(43) },
      fetchImpl: async (url) => {
        assert.equal(new URL(url).pathname, "/auth/v1/user");
        return authorizedUserResponse();
      },
    },
  );
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), {
    version: 1,
    suite: {
      kem: "DHKEM(X25519,HKDF-SHA256)",
      kdf: "HKDF-SHA256",
      aead: "AES-256-GCM",
      mode: "base",
    },
    deviceId: ENV.PC_RELAY_DEVICE_ID,
    keyId: "pc-key-01",
    publicKey: "B".repeat(43),
  });
  const missingRes = responseMock();
  await handleRelayPcKeyRequest(
    request("GET", undefined, "/api/relay/pc-key"),
    missingRes,
    {
      env: ENV,
      fetchImpl: async () => authorizedUserResponse(),
    },
  );
  assert.equal(missingRes.statusCode, 503);
  assert.deepEqual(missingRes.json(), {
    error: { code: "relay_pc_key_unavailable" },
  });
});
