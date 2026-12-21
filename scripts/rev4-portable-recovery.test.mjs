import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

import {
  openLocalSqliteDatabase,
  protectLocalDatabaseKeyHex,
} from "../apps/api/dist/local-data/database-key.js";
import {
  createPortableRecoveryArchive,
  assertRecoverySecretLength,
  ensureSingleOwnerScope,
  ensureRecoveryGrantKeyStore,
  getRecoveryTableInventory,
  openPortableRecoveryArchive,
  preparePortableRecoverySnapshotForPublish,
  readRecoverySecretFromPipe,
  replayRecoveryPolicies,
  restorePortableRecoveryArchive,
  reconcileInterruptedRecoveryPublication,
} from "./local-portable-recovery.mjs";
import { Rev4ConversationRepository } from "../apps/api/dist/assistant-runtime/rev4-conversation.repository.js";
import { LocalFileRepository } from "../apps/api/dist/local-data/local-file.repository.js";
import "./rev4-recovery-tombstones.test.mjs";

const projectRoot = path.resolve(import.meta.dirname, "..");
const databaseDirectory = path.join(projectRoot, ".cache", "test-dbs");
const fixtureMarker = "PORTABLE_RECOVERY_FIXTURE_MARKER_DO_NOT_USE";
const expectedOwnerScopedTables = [
  "profiles",
  "tasks",
  "events",
  "notes",
  "local_sessions",
  "device_pairings",
  "device_calendar_links",
  "phone_calendar_snapshots",
  "phone_calendar_requests",
  "rev4_device_pairings",
  "rev4_local_owner_binding",
  "rev4_device_sessions",
  "rev4_conversations",
  "rev4_messages",
  "rev4_runs",
  "rev4_write_confirmations",
  "reminders",
  "local_files",
  "local_file_uploads",
  "local_file_upload_chunks",
  "local_document_chunks",
  "memory_items",
  "memory_preferences",
].sort();

test("portable recovery secret enforces UTF-8 byte length boundaries", () => {
  assert.throws(
    () => assertRecoverySecretLength(Buffer.alloc(19)),
    /20 to 1024 UTF-8 bytes/u,
  );
  assert.equal(assertRecoverySecretLength(Buffer.alloc(20)), 20);
  assert.equal(assertRecoverySecretLength(Buffer.alloc(1024)), 1024);
  assert.throws(
    () => assertRecoverySecretLength(Buffer.alloc(1025)),
    /20 to 1024 UTF-8 bytes/u,
  );
  assert.throws(
    () => assertRecoverySecretLength(Buffer.from("ก".repeat(6), "utf8")),
    /20 to 1024 UTF-8 bytes/u,
  );
  assert.equal(
    assertRecoverySecretLength(Buffer.from("ก".repeat(7), "utf8")),
    21,
  );
});

test(
  "portable recovery reads a framed secret from a one-use local pipe",
  {
    skip: process.platform !== "win32",
  },
  async () => {
    const pipePath = `\\\\.\\pipe\\gf-recovery-${crypto.randomUUID().replaceAll("-", "")}`;
    const expected = Buffer.from(
      "fixture-only-recovery-pipe-secret-not-for-owner-use-2026",
      "utf8",
    );
    const server = net.createServer((socket) => {
      const frame = Buffer.alloc(4 + expected.length);
      frame.writeUInt32LE(expected.length, 0);
      expected.copy(frame, 4);
      socket.end(frame, () => frame.fill(0));
    });
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(pipePath, resolve);
    });

    try {
      const received = await readRecoverySecretFromPipe(pipePath);
      try {
        assert.deepEqual(received, expected);
      } finally {
        received.fill(0);
      }
    } finally {
      expected.fill(0);
      await new Promise((resolve) => server.close(resolve));
    }
  },
);

test("portable recovery rejects non-local or non-random pipe paths", async () => {
  await assert.rejects(
    readRecoverySecretFromPipe("C:\\secret.txt"),
    /Recovery secret pipe path is invalid/u,
  );
  await assert.rejects(
    readRecoverySecretFromPipe("\\\\.\\pipe\\gf-recovery-not-random"),
    /Recovery secret pipe path is invalid/u,
  );
});

test(
  "portable recovery rejects an abruptly closed local pipe",
  { skip: process.platform !== "win32", timeout: 3000 },
  async () => {
    const pipePath = `\\\\.\\pipe\\gf-recovery-${crypto.randomUUID().replaceAll("-", "")}`;
    const server = net.createServer((socket) => socket.destroy());
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(pipePath, resolve);
    });
    try {
      await assert.rejects(
        readRecoverySecretFromPipe(pipePath),
        /pipe (payload is invalid|closed|could not be read)/u,
      );
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  },
);

function createWorkspace() {
  fs.mkdirSync(databaseDirectory, { recursive: true });
  return fs.mkdtempSync(
    path.join(databaseDirectory, "portable-recovery-test-"),
  );
}

function databaseEnvironment(databaseKeyHex) {
  return {
    NODE_ENV: "test",
    LOCAL_DB_ENCRYPTION_REQUIRED: "true",
    LOCAL_DB_KEY_HEX: databaseKeyHex,
  };
}

const orchestrationSecret =
  "fixture-full-publication-secret-not-for-owner-use-2026";

async function withRestoreOrchestrationFixture(callback) {
  const workspace = createWorkspace();
  const grantDirectory = fs.mkdtempSync(
    path.join(projectRoot, ".local-data", "recovery-publication-fixture-"),
  );
  const sourcePath = path.join(workspace, "source.db");
  const snapshotPath = path.join(workspace, "snapshot.sqlcipher");
  const archivePath = path.join(workspace, "fixture.gfrec");
  const databasePath = path.join(workspace, "published.sqlcipher");
  const keyPath = path.join(workspace, "published-key.dpapi");
  const grantPath = path.join(grantDirectory, "keyring.dpapi");
  const env = {
    NODE_ENV: "recovery",
    LOCAL_DB_ENCRYPTION_REQUIRED: "true",
    REV4_GRANT_KEY_STORE_PATH: path.relative(projectRoot, grantPath),
  };
  const keyHex = crypto.randomBytes(32).toString("hex");
  const ownerId = crypto.randomUUID();
  const now = new Date();
  const originalEnv = {
    LOCAL_DB_PATH: process.env.LOCAL_DB_PATH,
    LOCAL_DB_KEY_HEX: process.env.LOCAL_DB_KEY_HEX,
    LOCAL_DB_ENCRYPTION_REQUIRED: process.env.LOCAL_DB_ENCRYPTION_REQUIRED,
  };
  let database;
  try {
    Object.assign(process.env, {
      LOCAL_DB_PATH: sourcePath,
      LOCAL_DB_KEY_HEX: keyHex,
      LOCAL_DB_ENCRYPTION_REQUIRED: "true",
    });
    const { LocalDatabase } =
      await import("../apps/api/dist/local-data/database.js");
    database = new LocalDatabase(sourcePath).db;
  } finally {
    for (const [name, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
  try {
    database
      .prepare(
        "INSERT INTO rev4_local_owner_binding(singleton_id, owner_id, bound_at) VALUES (1, ?, ?)",
      )
      .run(ownerId, now.toISOString());
    database
      .prepare(
        "INSERT INTO tasks(id, user_id, title, status, priority, created_at, updated_at) VALUES (?, ?, ?, 'todo', 'medium', ?, ?)",
      )
      .run(
        crypto.randomUUID(),
        ownerId,
        "synthetic nonempty source task",
        now.toISOString(),
        now.toISOString(),
      );
    const conversations = new Rev4ConversationRepository(
      { db: database },
      undefined,
    );
    const expiresAt = new Date(now.getTime() + 60 * 60 * 1000).toISOString();
    database
      .prepare(
        "INSERT INTO rev4_device_sessions(session_id, owner_id, device_id, access_token_hash, access_expires_at, refresh_token_hash, refresh_expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(
        crypto.randomUUID(),
        ownerId,
        crypto.randomUUID(),
        crypto.randomBytes(32).toString("hex"),
        expiresAt,
        crypto.randomBytes(32).toString("hex"),
        expiresAt,
        now.toISOString(),
      );
    const deletedConversation = conversations.createConversation(ownerId);
    conversations.createRun({
      ownerId,
      deviceId: crypto.randomUUID(),
      conversationId: deletedConversation.id,
      idempotencyKey: crypto.randomUUID(),
      inputHash: crypto.randomBytes(32).toString("hex"),
      text: "synthetic conversation removed by recovery tombstone",
    });
    const retainedConversation = conversations.createConversation(ownerId);
    conversations.createRun({
      ownerId,
      deviceId: crypto.randomUUID(),
      conversationId: retainedConversation.id,
      idempotencyKey: crypto.randomUUID(),
      inputHash: crypto.randomBytes(32).toString("hex"),
      text: "synthetic interrupted conversation",
    });
    const remoteTombstones = [
      {
        ownerId,
        tombstoneId: crypto.randomUUID(),
        conversationId: deletedConversation.id,
        createdAt: now.toISOString(),
        appliedAt: null,
      },
    ];
    const tableCounts = getRecoveryTableInventory(database);
    const ownerScopedTables = Object.keys(tableCounts).filter((tableName) => {
      const columns = database
        .prepare("SELECT name FROM pragma_table_info(?)")
        .all(tableName)
        .map((column) => column.name);
      return (
        columns.includes("owner_id") ||
        columns.includes("user_id") ||
        tableName === "profiles"
      );
    });
    assert.deepEqual(ownerScopedTables.sort(), expectedOwnerScopedTables);
    database.prepare("VACUUM INTO ?").run(snapshotPath);
    database.close();
    database = undefined;
    await createPortableRecoveryArchive({
      snapshotPath,
      databaseKeyHex: keyHex,
      schemaVersion: 10,
      tableCounts,
      passphrase: orchestrationSecret,
      archivePath,
    });
    const sourceHash = crypto
      .createHash("sha256")
      .update(fs.readFileSync(sourcePath))
      .digest("hex");
    const fixture = {
      workspace,
      sourcePath,
      sourceHash,
      archivePath,
      databasePath,
      keyPath,
      grantPath,
      env,
      ownerId,
      tableCounts,
      remoteTombstones,
      now,
    };
    await callback(fixture);
    assert.equal(
      crypto
        .createHash("sha256")
        .update(fs.readFileSync(sourcePath))
        .digest("hex"),
      sourceHash,
      "the isolated canonical source is byte-for-byte unchanged",
    );
  } finally {
    if (database?.open) database.close();
    fs.rmSync(workspace, { recursive: true, force: true });
    fs.rmSync(grantDirectory, { recursive: true, force: true });
  }
}

function fixtureRestoreOptions(fixture, overrides = {}) {
  return {
    archivePath: fixture.archivePath,
    databasePath: fixture.databasePath,
    keyPath: fixture.keyPath,
    env: fixture.env,
    passphrase: orchestrationSecret,
    referenceNow: fixture.now,
    ...overrides,
  };
}

function assertNoPublishedFixture(fixture) {
  for (const filePath of [
    fixture.databasePath,
    fixture.keyPath,
    fixture.grantPath,
    `${fixture.databasePath}.recovery-publish.json`,
  ])
    assert.equal(
      fs.existsSync(filePath),
      false,
      `${path.basename(filePath)} must not remain published`,
    );
  assert.equal(
    fs.readdirSync(fixture.workspace).some((name) => name.endsWith(".partial")),
    false,
  );
  assert.equal(
    fs
      .readdirSync(path.dirname(fixture.grantPath))
      .some((name) => name.endsWith(".partial")),
    false,
  );
}

test(
  "full portable restore publishes verified outputs before marking tombstones, with a private staging ACL",
  { skip: process.platform !== "win32" },
  async () => {
    await withRestoreOrchestrationFixture(async (fixture) => {
      let markerCalls = 0;
      let stageDirectory;
      const result = await restorePortableRecoveryArchive(
        fixtureRestoreOptions(fixture, {
          onCheckpoint(phase, context) {
            if (phase === "staging-protected") {
              stageDirectory = context.stageDirectory;
              const encoded = Buffer.from(stageDirectory, "utf8").toString(
                "base64",
              );
              const report = JSON.parse(
                execFileSync(
                  "powershell.exe",
                  [
                    "-NoProfile",
                    "-NonInteractive",
                    "-Command",
                    `$p=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encoded}')); $a=[IO.Directory]::GetAccessControl($p); [pscustomobject]@{protected=$a.AreAccessRulesProtected; sids=@($a.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]) | ForEach-Object {$_.IdentityReference.Value})} | ConvertTo-Json -Compress`,
                  ],
                  { encoding: "utf8", windowsHide: true },
                ),
              );
              assert.equal(report.protected, true);
              assert.equal(report.sids.length, 3);
              assert.equal(
                report.sids.includes("S-1-5-11"),
                false,
                "Authenticated Users cannot modify staging",
              );
              assert.equal(
                report.sids.includes("S-1-5-32-545"),
                false,
                "Users cannot read staging",
              );
            }
          },
          tombstoneService: {
            async listConversationDeletions(ownerId) {
              assert.equal(ownerId, fixture.ownerId);
              return fixture.remoteTombstones;
            },
            async markConversationDeletionsApplied(ownerId, ids) {
              markerCalls++;
              assert.equal(ownerId, fixture.ownerId);
              assert.deepEqual(ids, [
                fixture.remoteTombstones[0].conversationId,
              ]);
              assert.equal(
                JSON.parse(
                  fs.readFileSync(
                    `${fixture.databasePath}.recovery-publish.json`,
                    "utf8",
                  ),
                ).state,
                "committed",
              );
              for (const output of [
                fixture.databasePath,
                fixture.keyPath,
                fixture.grantPath,
              ])
                assert.equal(fs.existsSync(output), true);
              const restored = openLocalSqliteDatabase(
                fixture.databasePath,
                projectRoot,
                { ...fixture.env, LOCAL_DB_KEY_PATH: fixture.keyPath },
                { readonly: true },
              );
              try {
                assert.equal(
                  getRecoveryTableInventory(restored).rev4_write_confirmations,
                  0,
                );
                assert.equal(
                  restored.prepare("SELECT COUNT(*) AS count FROM tasks").get()
                    .count,
                  1,
                );
                assert.equal(
                  restored
                    .prepare(
                      "SELECT COUNT(*) AS count FROM rev4_conversations WHERE id = ?",
                    )
                    .get(ids[0]).count,
                  0,
                );
                assert.equal(
                  restored
                    .prepare(
                      "SELECT COUNT(*) AS count FROM rev4_runs WHERE state = 'failed' AND error_code = 'RUN_INTERRUPTED'",
                    )
                    .get().count,
                  1,
                );
                assert.equal(
                  restored.pragma("integrity_check", { simple: true }),
                  "ok",
                );
              } finally {
                restored.close();
              }
            },
          },
        }),
      );
      assert.equal(markerCalls, 1);
      assert.equal(result.tombstoneMarkersUpdated, 1);
      assert.equal(result.activeSessionCount, 0);
      assert.equal(result.rePairRequired, true);
      assert.equal(result.recoveryPolicy.revokedDeviceSessions, 1);
      assert.equal(result.ownerBindingCount, 1);
      assert.equal(
        result.ownerScopedTableCount,
        expectedOwnerScopedTables.length,
      );
      assert.equal(
        result.tableCountDeltas.some(
          (delta) =>
            delta.table === "rev4_conversations" &&
            delta.archived === 2 &&
            delta.restored === 1 &&
            delta.delta === -1,
        ),
        true,
      );
      assert.equal(result.recoveryPolicy.replayedDeletionTombstones, 1);
      assert.equal(result.currentUserGrantKeyStoreCreated, true);
      assert.equal(result.exclusivePublication, true);
      assert.equal(fs.existsSync(stageDirectory), false);
      assert.equal(
        fs.existsSync(`${fixture.databasePath}.recovery-publish.json`),
        false,
      );
    });
  },
);

for (const failurePhase of [
  "before-grant-key-store",
  "published-database",
  "published-key",
]) {
  test(
    `full portable restore rolls back injected ${failurePhase} failure`,
    { skip: process.platform !== "win32" },
    async () => {
      await withRestoreOrchestrationFixture(async (fixture) => {
        let markerCalls = 0;
        let stageDirectory;
        await assert.rejects(
          restorePortableRecoveryArchive(
            fixtureRestoreOptions(fixture, {
              onCheckpoint(phase, context) {
                stageDirectory = context.stageDirectory;
                if (phase === failurePhase)
                  throw new Error(`fixture injected ${failurePhase}`);
              },
              tombstoneService: {
                async listConversationDeletions() {
                  return fixture.remoteTombstones;
                },
                async markConversationDeletionsApplied() {
                  markerCalls++;
                },
              },
            }),
          ),
          new RegExp(`fixture injected ${failurePhase}`, "u"),
        );
        assert.equal(markerCalls, 0);
        assertNoPublishedFixture(fixture);
        assert.equal(fs.existsSync(stageDirectory), false);
      });
    },
  );
}

test(
  "full portable restore leaves outputs absent when the tombstone list fails",
  { skip: process.platform !== "win32" },
  async () => {
    await withRestoreOrchestrationFixture(async (fixture) => {
      let stageDirectory;
      let markerCalls = 0;
      await assert.rejects(
        restorePortableRecoveryArchive(
          fixtureRestoreOptions(fixture, {
            onCheckpoint(_phase, context) {
              stageDirectory = context.stageDirectory;
            },
            tombstoneService: {
              async listConversationDeletions() {
                throw new Error("fixture remote list unavailable");
              },
              async markConversationDeletionsApplied() {
                markerCalls++;
              },
            },
          }),
        ),
        /fixture remote list unavailable/u,
      );
      assertNoPublishedFixture(fixture);
      assert.equal(markerCalls, 0);
      assert.equal(fs.existsSync(stageDirectory), false);
    });
  },
);

test(
  "full portable restore preserves a destination created during its asynchronous work",
  { skip: process.platform !== "win32" },
  async () => {
    await withRestoreOrchestrationFixture(async (fixture) => {
      const foreign =
        "fixture concurrent destination must never be overwritten";
      await assert.rejects(
        restorePortableRecoveryArchive(
          fixtureRestoreOptions(fixture, {
            tombstoneService: {
              async listConversationDeletions() {
                fs.writeFileSync(fixture.databasePath, foreign, { flag: "wx" });
                return [];
              },
              async markConversationDeletionsApplied() {
                assert.fail("marker must not run");
              },
            },
          }),
        ),
        /unrecorded artifact|already exists|overwrite/u,
      );
      assert.equal(fs.readFileSync(fixture.databasePath, "utf8"), foreign);
      assert.equal(fs.existsSync(fixture.keyPath), false);
      assert.equal(fs.existsSync(fixture.grantPath), false);
    });
  },
);

test(
  "interrupted full restore reconciles recorded publication and permits a fresh retry",
  { skip: process.platform !== "win32" },
  async () => {
    await withRestoreOrchestrationFixture(async (fixture) => {
      const entryUrl = pathToFileURL(
        path.join(projectRoot, "scripts", "local-portable-recovery.mjs"),
      ).href;
      const options = fixtureRestoreOptions(fixture);
      const childScript = `import {restorePortableRecoveryArchive} from ${JSON.stringify(entryUrl)}; const options=${JSON.stringify(options)}; await restorePortableRecoveryArchive({...options,referenceNow:new Date(options.referenceNow),tombstoneService:{async listConversationDeletions(){return [];},async markConversationDeletionsApplied(){throw new Error('unexpected marker');}},onCheckpoint(phase){if(phase==='published-database')process.exit(86);}});`;
      assert.throws(
        () =>
          execFileSync(
            process.execPath,
            ["--input-type=module", "-e", childScript],
            {
              windowsHide: true,
              cwd: fixture.workspace,
              env: {
                ...process.env,
                TEMP: fixture.workspace,
                TMP: fixture.workspace,
              },
              stdio: "pipe",
            },
          ),
        (error) => error.status === 86,
      );
      assert.equal(fs.existsSync(fixture.databasePath), true);
      assert.equal(fs.existsSync(fixture.keyPath), false);
      const journal = JSON.parse(
        fs.readFileSync(
          `${fixture.databasePath}.recovery-publish.json`,
          "utf8",
        ),
      );
      assert.equal(journal.state, "publishing");
      const reconciled = await reconcileInterruptedRecoveryPublication({
        databasePath: fixture.databasePath,
        keyPath: fixture.keyPath,
        env: fixture.env,
      });
      assert.deepEqual(reconciled, {
        found: true,
        rolledBack: true,
        committed: false,
      });
      assertNoPublishedFixture(fixture);
      assert.equal(fs.existsSync(journal.stageDirectory), false);
      const retried = await restorePortableRecoveryArchive(
        fixtureRestoreOptions(fixture, {
          tombstoneService: {
            async listConversationDeletions() {
              return [];
            },
            async markConversationDeletionsApplied() {
              assert.fail("no tombstones");
            },
          },
        }),
      );
      assert.equal(retried.integrity, "ok");
      assert.equal(fs.existsSync(fixture.databasePath), true);
    });
  },
);

test(
  "an interrupted committed restore keeps all verified outputs",
  { skip: process.platform !== "win32" },
  async () => {
    await withRestoreOrchestrationFixture(async (fixture) => {
      const entryUrl = pathToFileURL(
        path.join(projectRoot, "scripts", "local-portable-recovery.mjs"),
      ).href;
      const options = fixtureRestoreOptions(fixture);
      const childScript = `import {restorePortableRecoveryArchive} from ${JSON.stringify(entryUrl)}; const options=${JSON.stringify(options)}; await restorePortableRecoveryArchive({...options,referenceNow:new Date(options.referenceNow),tombstoneService:{async listConversationDeletions(){return [];},async markConversationDeletionsApplied(){throw new Error('unexpected marker');}},onCheckpoint(phase){if(phase==='local-committed')process.exit(87);}});`;
      assert.throws(
        () =>
          execFileSync(
            process.execPath,
            ["--input-type=module", "-e", childScript],
            {
              windowsHide: true,
              cwd: fixture.workspace,
              env: {
                ...process.env,
                TEMP: fixture.workspace,
                TMP: fixture.workspace,
              },
              stdio: "pipe",
            },
          ),
        (error) => error.status === 87,
      );
      const journal = JSON.parse(
        fs.readFileSync(
          `${fixture.databasePath}.recovery-publish.json`,
          "utf8",
        ),
      );
      assert.equal(journal.state, "committed");
      const reconciled = await reconcileInterruptedRecoveryPublication({
        databasePath: fixture.databasePath,
        keyPath: fixture.keyPath,
        env: fixture.env,
      });
      assert.deepEqual(reconciled, {
        found: true,
        rolledBack: false,
        committed: true,
      });
      for (const output of [
        fixture.databasePath,
        fixture.keyPath,
        fixture.grantPath,
      ])
        assert.equal(fs.existsSync(output), true);
      assert.equal(fs.existsSync(journal.stageDirectory), false);
      assert.equal(
        fs.existsSync(`${fixture.databasePath}.recovery-publish.json`),
        false,
      );
      const restored = openLocalSqliteDatabase(
        fixture.databasePath,
        projectRoot,
        { ...fixture.env, LOCAL_DB_KEY_PATH: fixture.keyPath },
        { readonly: true },
      );
      try {
        assert.equal(
          restored.pragma("integrity_check", { simple: true }),
          "ok",
        );
        assert.equal(
          restored.prepare("SELECT COUNT(*) AS count FROM tasks").get().count,
          1,
        );
      } finally {
        restored.close();
      }
    });
  },
);

test(
  "a failed applied-marker write preserves the committed tombstone replay",
  { skip: process.platform !== "win32" },
  async () => {
    await withRestoreOrchestrationFixture(async (fixture) => {
      let markerCalls = 0;
      const result = await restorePortableRecoveryArchive(
        fixtureRestoreOptions(fixture, {
          tombstoneService: {
            async listConversationDeletions() {
              return fixture.remoteTombstones;
            },
            async markConversationDeletionsApplied() {
              markerCalls++;
              throw new Error("fixture marker service unavailable");
            },
          },
        }),
      );
      assert.equal(markerCalls, 1);
      assert.equal(result.tombstoneMarkersUpdated, 0);
      assert.equal(result.recoveryPolicy.replayedDeletionTombstones, 1);
      for (const output of [
        fixture.databasePath,
        fixture.keyPath,
        fixture.grantPath,
      ])
        assert.equal(fs.existsSync(output), true);
      assert.equal(
        fs.existsSync(`${fixture.databasePath}.recovery-publish.json`),
        false,
      );
      const restored = openLocalSqliteDatabase(
        fixture.databasePath,
        projectRoot,
        { ...fixture.env, LOCAL_DB_KEY_PATH: fixture.keyPath },
        { readonly: true },
      );
      try {
        assert.equal(
          restored
            .prepare(
              "SELECT COUNT(*) AS count FROM rev4_conversations WHERE id = ?",
            )
            .get(fixture.remoteTombstones[0].conversationId).count,
          0,
        );
      } finally {
        restored.close();
      }
    });
  },
);

test("portable restore fails closed before recovery replay if remote tombstones are unavailable", async () => {
  const workspace = createWorkspace();
  const databasePath = path.join(workspace, "tombstone-unavailable.db");
  const keyHex = crypto.randomBytes(32).toString("hex");
  const originalEnv = {
    LOCAL_DB_PATH: process.env.LOCAL_DB_PATH,
    LOCAL_DB_KEY_HEX: process.env.LOCAL_DB_KEY_HEX,
    LOCAL_DB_ENCRYPTION_REQUIRED: process.env.LOCAL_DB_ENCRYPTION_REQUIRED,
  };
  process.env.LOCAL_DB_PATH = databasePath;
  process.env.LOCAL_DB_KEY_HEX = keyHex;
  process.env.LOCAL_DB_ENCRYPTION_REQUIRED = "true";
  const { LocalDatabase } =
    await import("../apps/api/dist/local-data/database.js");
  const database = new LocalDatabase(databasePath).db;
  const ownerId = crypto.randomUUID();
  const conversations = new Rev4ConversationRepository(
    { db: database },
    undefined,
  );

  try {
    database
      .prepare(
        "INSERT INTO rev4_local_owner_binding(singleton_id, owner_id, bound_at) VALUES (1, ?, ?)",
      )
      .run(ownerId, new Date().toISOString());
    const conversation = conversations.createConversation(ownerId);

    await assert.rejects(
      preparePortableRecoverySnapshotForPublish(database, {
        async listConversationDeletions() {
          throw new Error("fixture tombstone service unavailable");
        },
      }),
      /fixture tombstone service unavailable/u,
    );

    const retained = database
      .prepare("SELECT deleted_at FROM rev4_conversations WHERE id = ?")
      .get(conversation.id);
    assert.equal(retained.deleted_at, null);
    assert.equal(database.pragma("integrity_check", { simple: true }), "ok");
  } finally {
    database.close();
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

test("portable recovery table inventory excludes SQLite internals and FTS shadows", () => {
  const workspace = createWorkspace();
  const databasePath = path.join(workspace, "inventory.db");
  const keyHex = crypto.randomBytes(32).toString("hex");
  const database = openLocalSqliteDatabase(
    databasePath,
    projectRoot,
    databaseEnvironment(keyHex),
  );
  try {
    database.exec(
      "CREATE TABLE owner_data (id INTEGER PRIMARY KEY); CREATE VIRTUAL TABLE owner_search USING fts5(value);",
    );
    assert.deepEqual(getRecoveryTableInventory(database), { owner_data: 0 });
  } finally {
    database.close();
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

test("portable recovery refuses rows outside its singleton Owner binding", () => {
  const workspace = createWorkspace();
  const databasePath = path.join(workspace, "wrong-owner.db");
  const keyHex = crypto.randomBytes(32).toString("hex");
  const database = openLocalSqliteDatabase(
    databasePath,
    projectRoot,
    databaseEnvironment(keyHex),
  );
  try {
    database.exec(
      "CREATE TABLE rev4_local_owner_binding (singleton_id INTEGER PRIMARY KEY, owner_id TEXT NOT NULL); CREATE TABLE tasks (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL); INSERT INTO rev4_local_owner_binding VALUES (1, 'owner-a'); INSERT INTO tasks VALUES ('task-1', 'owner-b');",
    );
    assert.throws(
      () => ensureSingleOwnerScope(database),
      /single local Owner binding/u,
    );
  } finally {
    database.close();
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

test(
  "a fresh recovery grant store creates a CurrentUser DPAPI key and can be reused",
  { skip: process.platform !== "win32" },
  () => {
    const relativeStorePath = path.join(
      ".local-data",
      `recovery-fixture-${crypto.randomUUID()}.dpapi`,
    );
    const env = {
      NODE_ENV: "production",
      REV4_GRANT_KEY_STORE_PATH: relativeStorePath,
    };
    const storePath = path.join(projectRoot, relativeStorePath);
    try {
      const created = ensureRecoveryGrantKeyStore(projectRoot, env);
      assert.equal(created.created, true);
      assert.equal(created.previousProfileGrantsInvalidated, true);
      assert.equal(fs.existsSync(storePath), true);

      const retained = ensureRecoveryGrantKeyStore(projectRoot, env);
      assert.equal(retained.created, false);
      assert.equal(retained.previousProfileGrantsInvalidated, false);
      assert.equal(retained.filePath, created.filePath);
    } finally {
      fs.rmSync(storePath, { force: true });
    }
  },
);

test("portable recovery archive is authenticated and restores SQLCipher without source DPAPI", async () => {
  const workspace = createWorkspace();
  const sourcePath = path.join(workspace, "source.db");
  const snapshotPath = path.join(workspace, "snapshot.sqlcipher");
  const restoredSnapshotPath = path.join(workspace, "restored.sqlcipher");
  const archivePath = path.join(workspace, "fixture.gfrec");
  const profileKeyPath = path.join(
    workspace,
    "restored-current-user.key.dpapi",
  );
  const rejectedSnapshotPath = path.join(workspace, "rejected.sqlcipher");
  const tamperedSnapshotPath = path.join(workspace, "tampered.sqlcipher");
  const tamperedArchivePath = path.join(workspace, "tampered.gfrec");
  const keyHex = crypto.randomBytes(32).toString("hex");
  const fixturePassphrase = Buffer.from(
    "fixture-only-recovery-secret-not-for-owner-use-2026",
    "utf8",
  );
  const sourceEnv = databaseEnvironment(keyHex);

  try {
    const source = openLocalSqliteDatabase(sourcePath, projectRoot, sourceEnv);
    source.exec(
      "CREATE TABLE rev4_local_owner_binding (singleton_id INTEGER PRIMARY KEY, owner_id TEXT NOT NULL); CREATE TABLE profiles (id TEXT PRIMARY KEY, owner_id TEXT UNIQUE NOT NULL); CREATE TABLE tasks (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, title TEXT NOT NULL); CREATE TABLE rev4_conversations (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, title TEXT NOT NULL); CREATE TABLE rev4_messages (id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES rev4_conversations(id), owner_id TEXT NOT NULL, content TEXT NOT NULL); CREATE TABLE local_files (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, file_name TEXT NOT NULL, size_bytes INTEGER NOT NULL, content BLOB NOT NULL, created_at TEXT NOT NULL, index_status TEXT NOT NULL); CREATE TABLE local_document_chunks (id TEXT PRIMARY KEY, file_id TEXT NOT NULL REFERENCES local_files(id) ON DELETE CASCADE, owner_id TEXT NOT NULL, chunk_index INTEGER NOT NULL, start_offset INTEGER NOT NULL, end_offset INTEGER NOT NULL, content TEXT NOT NULL, UNIQUE(file_id, chunk_index)); CREATE VIRTUAL TABLE local_document_chunks_fts USING fts5(chunk_id UNINDEXED, owner_id UNINDEXED, file_id UNINDEXED, content, tokenize='trigram'); CREATE TRIGGER local_document_chunks_fts_after_insert AFTER INSERT ON local_document_chunks BEGIN INSERT INTO local_document_chunks_fts(chunk_id, owner_id, file_id, content) VALUES (new.id, new.owner_id, new.file_id, new.content); END; CREATE TABLE memory_items (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, value TEXT NOT NULL); CREATE TABLE rev4_device_sessions (session_id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, access_token_hash TEXT NOT NULL); CREATE TABLE recovery_fixture (id INTEGER PRIMARY KEY, marker TEXT NOT NULL);",
    );
    const ownerId = "fixture-owner-001";
    source
      .prepare("INSERT INTO rev4_local_owner_binding VALUES (1, ?)")
      .run(ownerId);
    source.prepare("INSERT INTO profiles VALUES (?, ?)").run(ownerId, ownerId);
    source
      .prepare("INSERT INTO tasks VALUES (?, ?, ?)")
      .run("task-1", ownerId, "fixture task");
    source
      .prepare("INSERT INTO rev4_conversations VALUES (?, ?, ?)")
      .run("conversation-1", ownerId, "fixture conversation");
    source
      .prepare("INSERT INTO rev4_messages VALUES (?, ?, ?, ?)")
      .run("message-1", "conversation-1", ownerId, "fixture message");
    source
      .prepare("INSERT INTO local_files VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(
        "file-1",
        ownerId,
        "fixture file",
        12,
        Buffer.from("fixture file"),
        "2026-10-13T00:00:00.000Z",
        "indexed",
      );
    source
      .prepare(
        `INSERT INTO local_document_chunks
           (id, file_id, owner_id, chunk_index, start_offset, end_offset, content)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        "chunk-1",
        "file-1",
        ownerId,
        0,
        0,
        42,
        "cobalt archival beacon marks the northern test station",
      );
    source
      .prepare("INSERT INTO memory_items VALUES (?, ?, ?)")
      .run("memory-1", ownerId, "fixture memory");
    source
      .prepare("INSERT INTO rev4_device_sessions VALUES (?, ?, ?)")
      .run("session-1", ownerId, "fixture-token-hash");
    source
      .prepare("INSERT INTO recovery_fixture(marker) VALUES (?)")
      .run(fixtureMarker);
    source.pragma("user_version = 7");
    const sourceCounts = getRecoveryTableInventory(source);
    assert.equal(sourceCounts.profiles, 1);
    assert.equal(sourceCounts.tasks, 1);
    assert.equal(sourceCounts.rev4_conversations, 1);
    assert.equal(sourceCounts.rev4_messages, 1);
    assert.equal(sourceCounts.local_files, 1);
    assert.equal(sourceCounts.memory_items, 1);
    assert.equal(sourceCounts.rev4_device_sessions, 1);
    assert.equal(ensureSingleOwnerScope(source).ownerBindingCount, 1);
    assert.equal(source.pragma("foreign_key_check").length, 0);
    source.prepare("VACUUM INTO ?").run(snapshotPath);
    source.close();

    const created = await createPortableRecoveryArchive({
      snapshotPath,
      databaseKeyHex: keyHex,
      schemaVersion: 7,
      tableCounts: sourceCounts,
      passphrase: fixturePassphrase,
      archivePath,
      createdAt: "2026-10-13T00:00:00.000Z",
    });
    assert.equal(created.schemaVersion, 7);
    assert.equal(created.encryption, "AES-256-GCM");
    assert.equal(created.kdf, "scrypt-n131072-r8-p1");

    const archiveBytes = fs.readFileSync(archivePath);
    assert.equal(
      archiveBytes.includes(Buffer.from("SQLite format 3\0")),
      false,
    );
    assert.equal(archiveBytes.includes(Buffer.from(fixtureMarker)), false);
    assert.equal(archiveBytes.includes(Buffer.from(keyHex)), false);
    assert.equal(
      archiveBytes.includes(Buffer.from("cobalt archival beacon")),
      false,
      "the indexed document text is not readable in the recovery archive",
    );

    const opened = await openPortableRecoveryArchive({
      archivePath,
      snapshotPath: restoredSnapshotPath,
      passphrase: fixturePassphrase,
    });
    assert.equal(opened.databaseKey.toString("hex"), keyHex);
    assert.equal(opened.manifest.schemaVersion, 7);
    assert.deepEqual(opened.manifest.tableCounts, sourceCounts);
    assert.equal(opened.manifest.ownerScope, "single-local-owner");

    const restored = openLocalSqliteDatabase(
      restoredSnapshotPath,
      projectRoot,
      databaseEnvironment(opened.databaseKey.toString("hex")),
      { readonly: true },
    );
    try {
      assert.equal(restored.pragma("integrity_check", { simple: true }), "ok");
      assert.equal(restored.pragma("foreign_key_check").length, 0);
      assert.equal(restored.pragma("user_version", { simple: true }), 7);
      assert.deepEqual(getRecoveryTableInventory(restored), sourceCounts);
      assert.equal(
        restored
          .prepare("SELECT COUNT(DISTINCT owner_id) AS owners FROM tasks")
          .get().owners,
        1,
      );
      assert.equal(
        restored.prepare("SELECT marker FROM recovery_fixture").get().marker,
        fixtureMarker,
      );
      const restoredFiles = new LocalFileRepository({ db: restored });
      assert.deepEqual(
        restoredFiles.searchDocuments(ownerId, "cobalt archival beacon", 5),
        [
          {
            fileId: "file-1",
            fileName: "fixture file",
            chunkIndex: 1,
            content: "cobalt archival beacon marks the northern test station",
          },
        ],
        "an indexed source remains searchable after portable recovery restore",
      );
      assert.equal(
        restored.prepare("SELECT COUNT(*) AS files FROM local_files").get()
          .files,
        1,
      );
      assert.equal(
        restored
          .prepare("SELECT COUNT(*) AS sessions FROM rev4_device_sessions")
          .get().sessions,
        1,
        "the archive preserves session history until restore policy is replayed",
      );
    } finally {
      restored.close();
    }

    if (process.platform === "win32") {
      fs.writeFileSync(
        profileKeyPath,
        protectLocalDatabaseKeyHex(
          opened.databaseKey.toString("hex"),
          projectRoot,
        ),
        { encoding: "utf8", flag: "wx" },
      );
      const profileRestored = openLocalSqliteDatabase(
        restoredSnapshotPath,
        projectRoot,
        { NODE_ENV: "test", LOCAL_DB_KEY_PATH: profileKeyPath },
        { readonly: true },
      );
      try {
        assert.equal(
          profileRestored.prepare("SELECT marker FROM recovery_fixture").get()
            .marker,
          fixtureMarker,
        );
      } finally {
        profileRestored.close();
      }
    }
    opened.databaseKey.fill(0);

    await assert.rejects(
      openPortableRecoveryArchive({
        archivePath,
        snapshotPath: rejectedSnapshotPath,
        passphrase: Buffer.from("wrong-fixture-secret-that-is-long-enough"),
      }),
    );
    assert.equal(fs.existsSync(rejectedSnapshotPath), false);

    fs.copyFileSync(archivePath, tamperedArchivePath);
    const handle = fs.openSync(tamperedArchivePath, "r+");
    try {
      const last = Buffer.alloc(1);
      fs.readSync(handle, last, 0, 1, fs.fstatSync(handle).size - 1);
      last[0] ^= 0x01;
      fs.writeSync(handle, last, 0, 1, fs.fstatSync(handle).size - 1);
      fs.fsyncSync(handle);
    } finally {
      fs.closeSync(handle);
    }
    await assert.rejects(
      openPortableRecoveryArchive({
        archivePath: tamperedArchivePath,
        snapshotPath: tamperedSnapshotPath,
        passphrase: fixturePassphrase,
      }),
    );
    assert.equal(fs.existsSync(tamperedSnapshotPath), false);
  } finally {
    fixturePassphrase.fill(0);
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

test("portable recovery archive refuses to overwrite an existing destination", async () => {
  const workspace = createWorkspace();
  const sourcePath = path.join(workspace, "source.db");
  const snapshotPath = path.join(workspace, "snapshot.sqlcipher");
  const archivePath = path.join(workspace, "existing.gfrec");
  const keyHex = crypto.randomBytes(32).toString("hex");
  const fixturePassphrase = Buffer.from(
    "fixture-only-recovery-secret-not-for-owner-use-2026",
    "utf8",
  );
  try {
    const source = openLocalSqliteDatabase(
      sourcePath,
      projectRoot,
      databaseEnvironment(keyHex),
    );
    source.exec(
      "CREATE TABLE rev4_local_owner_binding (singleton_id INTEGER PRIMARY KEY, owner_id TEXT NOT NULL); CREATE TABLE profiles (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL);",
    );
    source
      .prepare("INSERT INTO rev4_local_owner_binding VALUES (1, ?)")
      .run("fixture-owner-001");
    source
      .prepare("INSERT INTO profiles VALUES (?, ?)")
      .run("fixture-owner-001", "fixture-owner-001");
    source.pragma("user_version = 7");
    const tableCounts = getRecoveryTableInventory(source);
    source.prepare("VACUUM INTO ?").run(snapshotPath);
    source.close();
    fs.writeFileSync(archivePath, "preserve-existing");
    await assert.rejects(
      createPortableRecoveryArchive({
        snapshotPath,
        databaseKeyHex: keyHex,
        schemaVersion: 7,
        tableCounts,
        passphrase: fixturePassphrase,
        archivePath,
      }),
      /already exists/u,
    );
    assert.equal(fs.readFileSync(archivePath, "utf8"), "preserve-existing");
  } finally {
    fixturePassphrase.fill(0);
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

test("restore replays conversation deletion and configured expiry policies", async () => {
  const workspace = createWorkspace();
  const databasePath = path.join(workspace, "policy-replay.db");
  const keyHex = crypto.randomBytes(32).toString("hex");
  const originalEnv = {
    LOCAL_DB_PATH: process.env.LOCAL_DB_PATH,
    LOCAL_DB_KEY_HEX: process.env.LOCAL_DB_KEY_HEX,
    LOCAL_DB_ENCRYPTION_REQUIRED: process.env.LOCAL_DB_ENCRYPTION_REQUIRED,
  };
  process.env.LOCAL_DB_PATH = databasePath;
  process.env.LOCAL_DB_KEY_HEX = keyHex;
  process.env.LOCAL_DB_ENCRYPTION_REQUIRED = "true";
  const { LocalDatabase } =
    await import("../apps/api/dist/local-data/database.js");
  const database = new LocalDatabase(databasePath).db;
  const ownerId = crypto.randomUUID();
  const deviceId = crypto.randomUUID();
  const now = new Date();
  const old = new Date(now.getTime() - 31 * 24 * 60 * 60 * 1000);
  const localDatabase = { db: database };
  const conversations = new Rev4ConversationRepository(
    localDatabase,
    undefined,
  );
  const files = new LocalFileRepository(localDatabase);
  const { LocalSessionService } =
    await import("../apps/api/dist/local-auth/local-session.service.js");
  const sessions = new LocalSessionService(localDatabase);

  try {
    database
      .prepare(
        "INSERT INTO rev4_local_owner_binding(singleton_id, owner_id, bound_at) VALUES (1, ?, ?)",
      )
      .run(ownerId, now.toISOString());

    const accessToken = `fixture-access-${crypto.randomBytes(20).toString("base64url")}`;
    const refreshToken = `fixture-refresh-${crypto.randomBytes(20).toString("base64url")}`;
    const sessionId = crypto.randomUUID();
    database
      .prepare(
        `INSERT INTO rev4_device_sessions
          (session_id, owner_id, device_id, access_token_hash, access_expires_at,
           refresh_token_hash, refresh_expires_at, created_at, last_refreshed_at, revoked_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)`,
      )
      .run(
        sessionId,
        ownerId,
        deviceId,
        crypto.createHash("sha256").update(accessToken, "utf8").digest("hex"),
        new Date(now.getTime() + 60_000).toISOString(),
        crypto.createHash("sha256").update(refreshToken, "utf8").digest("hex"),
        new Date(now.getTime() + 60_000).toISOString(),
        now.toISOString(),
      );
    assert.equal(sessions.validateAccessToken(accessToken)?.ownerId, ownerId);

    const retainedConversation = conversations.createConversation(ownerId);
    const retained = conversations.createRun({
      ownerId,
      deviceId,
      conversationId: retainedConversation.id,
      idempotencyKey: crypto.randomUUID(),
      inputHash: crypto.randomBytes(32).toString("hex"),
      text: "retained final message",
    }).run;
    const append = (seq, type, data) =>
      conversations.appendEvent(retained.id, {
        contractVersion: "r4-ipc/0.2",
        runId: retained.id,
        epoch: retained.epoch,
        seq,
        timestamp: old.toISOString(),
        type,
        data,
      });
    append(1, "run.state", { state: "accepted" });
    append(2, "run.state", { state: "running" });
    append(3, "text.final", { text: "retained assistant reply" });
    append(4, "run.state", { state: "completed" });
    database
      .prepare(
        `INSERT INTO rev4_tool_receipts
          (jti, run_id, request_hash, receipt_json, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        crypto.randomUUID(),
        retained.id,
        crypto.randomBytes(32).toString("hex"),
        "{}",
        old.toISOString(),
      );

    const deletedConversation = conversations.createConversation(ownerId);
    database
      .prepare(
        "UPDATE rev4_conversations SET deleted_at = ?, updated_at = ? WHERE id = ?",
      )
      .run(now.toISOString(), now.toISOString(), deletedConversation.id);

    const interruptedConversation = conversations.createConversation(ownerId);
    const interrupted = conversations.createRun({
      ownerId,
      deviceId,
      conversationId: interruptedConversation.id,
      idempotencyKey: crypto.randomUUID(),
      inputHash: crypto.randomBytes(32).toString("hex"),
      text: "interrupted user message",
    }).run;

    const restoredDeletedConversation =
      conversations.createConversation(ownerId);
    const restoredDeletedRun = conversations.createRun({
      ownerId,
      deviceId,
      conversationId: restoredDeletedConversation.id,
      idempotencyKey: crypto.randomUUID(),
      inputHash: crypto.randomBytes(32).toString("hex"),
      text: "synthetic text removed by a remote deletion tombstone",
    }).run;
    const remoteTombstones = [
      {
        ownerId,
        tombstoneId: crypto.randomUUID(),
        conversationId: restoredDeletedConversation.id,
        createdAt: now.toISOString(),
        appliedAt: null,
      },
    ];

    const upload = files.beginUpload(ownerId, "expired.txt", 4);
    const bytes = Buffer.from("data");
    files.putUploadChunk(
      ownerId,
      upload.upload_id,
      0,
      bytes,
      crypto.createHash("sha256").update(bytes).digest("hex"),
    );
    database
      .prepare(
        "UPDATE local_file_uploads SET expires_at = ? WHERE upload_id = ?",
      )
      .run(old.toISOString(), upload.upload_id);

    let requestedOwnerId;
    const prepared = await preparePortableRecoverySnapshotForPublish(
      database,
      {
        async listConversationDeletions(requestedOwner) {
          requestedOwnerId = requestedOwner;
          return remoteTombstones;
        },
      },
      now,
    );
    const replay = prepared.recoveryPolicy;

    assert.equal(requestedOwnerId, ownerId);
    assert.equal(replay.revokedDeviceSessions, 1);
    assert.equal(sessions.validateAccessToken(accessToken), null);
    assert.equal(sessions.rotateRefreshToken(refreshToken), null);
    assert.equal(
      database
        .prepare(
          "SELECT revoked_at FROM rev4_device_sessions WHERE session_id = ?",
        )
        .get(sessionId).revoked_at,
      now.toISOString(),
      "restore revokes prior-profile sessions at the recovery reference time",
    );
    assert.equal(replay.purgedConversations, 1);
    assert.equal(replay.remoteTombstonesChecked, 1);
    assert.equal(replay.replayedDeletionTombstones, 1);
    assert.equal(replay.purgedConversationMemories, 0);
    assert.equal(replay.interruptedRuns.failed, 2);
    assert.equal(conversations.getRun(ownerId, interrupted.id).state, "failed");
    assert.equal(
      conversations.getRun(ownerId, interrupted.id).errorCode,
      "RUN_INTERRUPTED",
    );
    assert.equal(
      database
        .prepare(
          "SELECT COUNT(*) AS count FROM rev4_conversations WHERE id = ?",
        )
        .get(deletedConversation.id).count,
      0,
    );
    assert.equal(
      database
        .prepare(
          "SELECT COUNT(*) AS count FROM rev4_conversations WHERE id = ?",
        )
        .get(restoredDeletedConversation.id).count,
      0,
      "a content-free hosted tombstone purges the matching conversation before restore publish",
    );
    assert.equal(
      database
        .prepare("SELECT COUNT(*) AS count FROM rev4_messages WHERE run_id = ?")
        .get(restoredDeletedRun.id).count,
      0,
      "tombstone replay removes conversation messages and run rows",
    );
    assert.equal(
      database
        .prepare(
          "SELECT COUNT(*) AS count FROM rev4_run_events WHERE run_id = ?",
        )
        .get(retained.id).count,
      0,
      "terminal run events older than 30 days are purged",
    );
    assert.equal(
      database
        .prepare(
          "SELECT COUNT(*) AS count FROM rev4_tool_receipts WHERE run_id = ?",
        )
        .get(retained.id).count,
      0,
      "terminal tool receipts older than 30 days are purged",
    );
    assert.equal(
      database
        .prepare(
          "SELECT COUNT(*) AS count FROM rev4_messages WHERE conversation_id = ?",
        )
        .get(retainedConversation.id).count,
      2,
      "undeleted conversations and their content remain",
    );
    assert.equal(replay.fileUploads, 1);
    assert.equal(
      database
        .prepare("SELECT COUNT(*) AS count FROM local_file_upload_chunks")
        .get().count,
      0,
    );
    assert.equal(database.pragma("integrity_check", { simple: true }), "ok");
    assert.equal(database.pragma("foreign_key_check").length, 0);

    const replayedAgain = replayRecoveryPolicies(
      database,
      now,
      remoteTombstones,
    );
    assert.deepEqual(replayedAgain.interruptedRuns, {
      failed: 0,
      completed: 0,
    });
    assert.equal(replayedAgain.revokedDeviceSessions, 0);
    assert.equal(replayedAgain.purgedConversations, 0);
    assert.equal(replayedAgain.remoteTombstonesChecked, 1);
    assert.equal(replayedAgain.replayedDeletionTombstones, 0);
    assert.deepEqual(replayedAgain.runArtifacts, {
      runEvents: 0,
      toolReceipts: 0,
    });
    assert.equal(replayedAgain.fileUploads, 0);
  } finally {
    database.close();
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});
