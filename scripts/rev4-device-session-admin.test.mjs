import assert from "node:assert/strict";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

const ownerId = "10000000-0000-4000-8000-000000000001";
const otherOwnerId = "10000000-0000-4000-8000-000000000002";
const currentDirectory = path.resolve(process.cwd(), ".cache", "test-dbs");
const databasePath = path.join(
  currentDirectory,
  `rev4-device-admin-${process.pid}-${crypto.randomUUID()}.db`,
);
const managerPath = path.resolve(
  process.cwd(),
  "scripts",
  "manage-local-device-sessions.mjs",
);
const sessionOne = "30000000-0000-4000-8000-000000000001";
const sessionTwo = "30000000-0000-4000-8000-000000000002";
const otherOwnerSession = "30000000-0000-4000-8000-000000000003";
const deviceOne = "40000000-0000-4000-8000-000000000001";
const deviceTwo = "40000000-0000-4000-8000-000000000002";
const otherOwnerDevice = "40000000-0000-4000-8000-000000000003";

fs.mkdirSync(currentDirectory, { recursive: true });
const db = new DatabaseSync(databasePath);
db.exec("PRAGMA journal_mode = WAL;");
db.exec(`
  CREATE TABLE rev4_device_sessions (
    session_id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    access_token_hash TEXT NOT NULL UNIQUE,
    access_expires_at TEXT NOT NULL,
    refresh_token_hash TEXT NOT NULL UNIQUE,
    refresh_expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    last_refreshed_at TEXT,
    revoked_at TEXT
  );
`);
const expires = new Date(Date.now() + 60 * 60 * 1000).toISOString();
const insert = db.prepare(`
  INSERT INTO rev4_device_sessions (
    session_id, owner_id, device_id, access_token_hash, access_expires_at,
    refresh_token_hash, refresh_expires_at, created_at, last_refreshed_at,
    revoked_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)
`);
for (const [id, rowOwner, deviceId] of [
  [sessionOne, ownerId, deviceOne],
  [sessionTwo, ownerId, deviceTwo],
  [otherOwnerSession, otherOwnerId, otherOwnerDevice],
]) {
  insert.run(
    id,
    rowOwner,
    deviceId,
    `access-token-hash-${id}`,
    expires,
    `refresh-token-hash-${id}`,
    expires,
    new Date().toISOString(),
  );
}
function runManager(args, extraEnv = {}) {
  return spawnSync(process.execPath, [managerPath, ...args], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: {
      ...process.env,
      LOCAL_DB_PATH: databasePath,
      LOCAL_OWNER_ID: ownerId,
      ...extraEnv,
    },
    timeout: 10_000,
  });
}

test.after(() => db.close());

test("local device-session admin lists redacted sessions and revokes one owner-scoped session only after confirmation", () => {
  const listed = runManager(["list"]);
  assert.equal(listed.status, 0, listed.stderr);
  assert.match(listed.stdout, new RegExp(sessionOne));
  assert.match(listed.stdout, new RegExp(sessionTwo));
  assert.doesNotMatch(listed.stdout, new RegExp(otherOwnerSession));
  assert.doesNotMatch(listed.stdout, /accessTokenHash|refreshTokenHash/iu);
  assert.doesNotMatch(listed.stdout, /access-token-hash-|refresh-token-hash-/u);

  const dryRun = runManager(["revoke", sessionOne]);
  assert.equal(dryRun.status, 0, dryRun.stderr);
  assert.match(dryRun.stdout, /DRY RUN/u);

  let check = new DatabaseSync(databasePath, { readOnly: true });
  assert.equal(
    check
      .prepare(
        "SELECT revoked_at FROM rev4_device_sessions WHERE session_id = ?",
      )
      .get(sessionOne).revoked_at,
    null,
  );
  check.close();

  const confirmed = runManager(["revoke", sessionOne, "--confirm"]);
  assert.equal(confirmed.status, 0, confirmed.stderr);
  assert.match(confirmed.stdout, /Revoked session/u);

  check = new DatabaseSync(databasePath, { readOnly: true });
  const rows = check
    .prepare(
      "SELECT session_id, owner_id, revoked_at FROM rev4_device_sessions ORDER BY session_id",
    )
    .all();
  check.close();
  assert.ok(rows.find((row) => row.session_id === sessionOne).revoked_at);
  assert.equal(
    rows.find((row) => row.session_id === sessionTwo).revoked_at,
    null,
  );
  assert.equal(
    rows.find((row) => row.session_id === otherOwnerSession).revoked_at,
    null,
  );

  const foreignOwnerAttempt = runManager([
    "revoke",
    otherOwnerSession,
    "--confirm",
  ]);
  assert.equal(foreignOwnerAttempt.status, 0, foreignOwnerAttempt.stderr);
  assert.match(foreignOwnerAttempt.stdout, /No active session/u);
});

test("local device-session admin rejects invalid commands and refuses missing owner configuration", () => {
  const badCommand = runManager(["revoke", "not-a-uuid", "--confirm"]);
  assert.notEqual(badCommand.status, 0);
  assert.match(badCommand.stderr, /Usage:/u);

  const missingOwner = runManager(["list"], { LOCAL_OWNER_ID: "" });
  assert.notEqual(missingOwner.status, 0);
  assert.match(missingOwner.stderr, /LOCAL_OWNER_ID/u);
});
