import assert from "node:assert/strict";
import test from "node:test";

import { parseRuntimeConfig } from "../apps/client/src/app/core/runtime-config-validation.ts";
import { resolveBusinessDataRoute } from "../apps/client/src/app/core/business-data-routing.ts";

const validConfig = {
  apiBaseUrl: "http://127.0.0.1:3001",
  supabaseUrl: "http://127.0.0.1:54321",
  supabasePublishableKey: "public-test-key",
  webAuthRedirectUrl: "http://127.0.0.1:4200/auth/callback",
  nativeAuthRedirectUrl: "app.gfweb.secretary://auth/callback",
  systemDataBackend: "supabase",
  systemMemoryEnabled: false,
  systemFileStorageEnabled: false,
  systemDocumentRagEnabled: false,
  systemAudioEnabled: false,
  remoteRelayEnabled: false,
  publicSignupEnabled: false,
};

test("runtime config accepts only the declared System data backends", () => {
  assert.equal(parseRuntimeConfig(validConfig).systemDataBackend, "supabase");
  assert.equal(
    parseRuntimeConfig({ ...validConfig, systemDataBackend: "local" })
      .systemDataBackend,
    "local",
  );
  assert.throws(
    () => parseRuntimeConfig({ ...validConfig, systemDataBackend: "unknown" }),
    /systemDataBackend must be supabase or local/u,
  );
  assert.throws(
    () =>
      parseRuntimeConfig({ ...validConfig, systemDocumentRagEnabled: "true" }),
    /systemDocumentRagEnabled must be a boolean/u,
  );
  const legacyConfig = Object.fromEntries(
    Object.entries(validConfig).filter(([key]) => key !== "systemDataBackend"),
  );
  assert.throws(
    () => parseRuntimeConfig(legacyConfig),
    /systemDataBackend must be supabase or local/u,
  );
});

test("runtime config rejects malformed objects and empty required strings", () => {
  assert.throws(() => parseRuntimeConfig(null), /must be an object/u);
  assert.throws(
    () => parseRuntimeConfig({ ...validConfig, apiBaseUrl: " " }),
    /field apiBaseUrl is invalid/u,
  );
  assert.throws(
    () => parseRuntimeConfig({ ...validConfig, systemMemoryEnabled: "true" }),
    /systemMemoryEnabled must be a boolean/u,
  );
  assert.throws(
    () =>
      parseRuntimeConfig({ ...validConfig, systemFileStorageEnabled: "true" }),
    /systemFileStorageEnabled must be a boolean/u,
  );
  assert.throws(
    () => parseRuntimeConfig({ ...validConfig, systemAudioEnabled: "true" }),
    /systemAudioEnabled must be a boolean/u,
  );
  assert.throws(
    () => parseRuntimeConfig({ ...validConfig, publicSignupEnabled: "false" }),
    /publicSignupEnabled must be a boolean/u,
  );
});

test("public registration requires an explicit boolean runtime policy", () => {
  assert.equal(parseRuntimeConfig(validConfig).publicSignupEnabled, false);
  assert.equal(
    parseRuntimeConfig({ ...validConfig, publicSignupEnabled: true })
      .publicSignupEnabled,
    true,
  );
});

test("business data route selection keeps the chosen backend and path together", () => {
  assert.deepEqual(
    resolveBusinessDataRoute("supabase", "/tasks", "/system-data/v1/tasks"),
    { backend: "supabase", path: "/tasks" },
  );
  assert.deepEqual(
    resolveBusinessDataRoute("local", "/tasks", "/system-data/v1/tasks"),
    { backend: "local", path: "/system-data/v1/tasks" },
  );
});
