import assert from "node:assert/strict";
import test from "node:test";

import {
  clearTabDeviceSession,
  restoreTabDeviceSession,
  storeTabDeviceSession,
  TAB_DEVICE_SESSION_KEY,
} from "../apps/client/src/app/core/tab-device-session-store.mjs";

const now = Date.parse("2026-10-12T00:00:00.000Z");

function createStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
    values,
  };
}

function session(overrides = {}) {
  return {
    accessToken: "a".repeat(48),
    refreshToken: "r".repeat(48),
    accessExpiresAt: "2026-10-11T23:59:00.000Z",
    refreshExpiresAt: "2026-11-11T00:00:00.000Z",
    sessionId: "11111111-1111-4111-8111-111111111111",
    userId: "22222222-2222-4222-8222-222222222222",
    ownerId: "33333333-3333-4333-8333-333333333333",
    deviceId: "44444444-4444-4444-8444-444444444444",
    ...overrides,
  };
}

function parseSession(value) {
  if (
    value &&
    typeof value === "object" &&
    typeof value.refreshToken === "string" &&
    typeof value.refreshExpiresAt === "string"
  ) {
    return { success: true, data: value };
  }
  return { success: false };
}

test("paired browser session survives reload in tab storage until refresh expiry", () => {
  const storage = createStorage();
  const paired = session();

  storeTabDeviceSession(storage, paired);

  assert.equal(storage.values.has(TAB_DEVICE_SESSION_KEY), true);
  assert.deepEqual(restoreTabDeviceSession(storage, parseSession, now), paired);
  assert.deepEqual(
    restoreTabDeviceSession(storage, parseSession, now).accessExpiresAt,
    "2026-10-11T23:59:00.000Z",
    "an expired access token remains restorable so getAccessToken can rotate it",
  );
});

test("expired refresh sessions are removed and require pairing again", () => {
  const storage = createStorage();
  storeTabDeviceSession(
    storage,
    session({ refreshExpiresAt: "2026-10-11T23:59:59.000Z" }),
  );

  assert.equal(restoreTabDeviceSession(storage, parseSession, now), null);
  assert.equal(storage.values.has(TAB_DEVICE_SESSION_KEY), false);
});

test("malformed and schema-rejected session values are cleared", () => {
  const storage = createStorage();
  storage.setItem(TAB_DEVICE_SESSION_KEY, "not-json");
  assert.equal(restoreTabDeviceSession(storage, parseSession, now), null);
  assert.equal(storage.values.has(TAB_DEVICE_SESSION_KEY), false);

  storeTabDeviceSession(storage, { refreshExpiresAt: "2026-11-11T00:00:00Z" });
  assert.equal(restoreTabDeviceSession(storage, parseSession, now), null);
  assert.equal(storage.values.has(TAB_DEVICE_SESSION_KEY), false);
});

test("clearing a tab session leaves its device identity intact", () => {
  const storage = createStorage();
  storeTabDeviceSession(storage, session());
  storage.setItem("rev4-device-id", session().deviceId);

  clearTabDeviceSession(storage);

  assert.equal(storage.values.has(TAB_DEVICE_SESSION_KEY), false);
  assert.equal(storage.getItem("rev4-device-id"), session().deviceId);
});
