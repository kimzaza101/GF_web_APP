import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import crypto from "node:crypto";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { Rev4ToolReceiptSchema } from "@secretary/contracts";
import { pgSkip, useTestOwners } from "./rev4-test-db.mjs";

const testUserId = "10000000-0000-4000-8000-000000000001";
const otherOwnerId = "10000000-0000-4000-8000-000000000099";
const testDeviceId = "30000000-0000-4000-8000-000000000001";
useTestOwners(testUserId, otherOwnerId);
const sha256 = (value) =>
  crypto.createHash("sha256").update(value).digest("hex");
const grantKeys = crypto.generateKeyPairSync("ed25519");
process.env.REV4_GRANT_KEY_ID = "test-ed25519-v1";
process.env.REV4_GRANT_PRIVATE_KEY_PEM_B64 = Buffer.from(
  grantKeys.privateKey.export({ type: "pkcs8", format: "pem" }),
).toString("base64");
process.env.REV4_GRANT_PUBLIC_KEY_PEM_B64 = Buffer.from(
  grantKeys.publicKey.export({ type: "spki", format: "pem" }),
).toString("base64");
delete process.env.REV4_GRANT_PUBLIC_KEYRING_JSON;

// Import compiled modules
const { PostgresDatabase } =
  await import("../apps/api/dist/local-data/postgres-database.js");
const { TasksRepository } =
  await import("../apps/api/dist/local-data/tasks.repository.js");
const { EventsRepository } =
  await import("../apps/api/dist/local-data/events.repository.js");
const { NotesRepository } =
  await import("../apps/api/dist/local-data/notes.repository.js");
const { ProfilesRepository } =
  await import("../apps/api/dist/local-data/profiles.repository.js");
const { AgendaExecutor } =
  await import("../apps/api/dist/local-data/agenda-executor.js");

const { Rev4ConversationRepository } =
  await import("../apps/api/dist/assistant-runtime/rev4-conversation.repository.js");
const { AudioCacheService } =
  await import("../apps/api/dist/assistant-runtime/audio-cache.service.js");
const { Rev4SystemPortController } =
  await import("../apps/api/dist/assistant-runtime/rev4-system-port.controller.js");
const { Rev4GrantExecutionRepository } =
  await import("../apps/api/dist/assistant-runtime/rev4-grant-execution.repository.js");
const { Rev4ConversationService } =
  await import("../apps/api/dist/assistant-runtime/rev4-conversation.service.js");
const { Rev4EventStreamValidator } =
  await import("../apps/api/dist/assistant-runtime/rev4-event-stream.js");
const {
  Rev4GrantKeyConfigurationError,
  signRev4RunGrant,
  verifyRev4RunGrantSignature,
} = await import("../apps/api/dist/assistant-runtime/rev4-grant-signature.js");
const { deriveRunGrantExpiry, MAX_RUN_GRANT_LIFETIME_MS } =
  await import("../apps/api/dist/assistant-runtime/rev4-grant-limits.js");
const { resolveSystemBindHost } =
  await import("../apps/api/dist/server-host.js");

test("Rev4 run grants derive expiry from their exact issue timestamp", () => {
  const issuedAt = new Date("2026-10-10T02:35:25.391Z");
  const expiresAt = deriveRunGrantExpiry(issuedAt);

  assert.equal(expiresAt.toISOString(), "2026-10-10T02:45:25.391Z");
  assert.equal(
    expiresAt.getTime() - issuedAt.getTime(),
    MAX_RUN_GRANT_LIFETIME_MS,
  );
});

test("Rev4 grant keyring accepts overlap keys and revokes removed key IDs", () => {
  const envNames = [
    "REV4_GRANT_KEY_ID",
    "REV4_GRANT_PRIVATE_KEY_PEM_B64",
    "REV4_GRANT_PUBLIC_KEY_PEM_B64",
    "REV4_GRANT_PUBLIC_KEYRING_JSON",
  ];
  const previous = Object.fromEntries(
    envNames.map((name) => [name, process.env[name]]),
  );
  const nextKeys = crypto.generateKeyPairSync("ed25519");
  const oldId = "test-ed25519-v1";
  const nextId = "test-ed25519-v2";
  const encodePem = (key, type) =>
    Buffer.from(key.export({ type, format: "pem" })).toString("base64");
  const oldPublic = process.env.REV4_GRANT_PUBLIC_KEY_PEM_B64;
  const nextPrivate = encodePem(nextKeys.privateKey, "pkcs8");
  const nextPublic = encodePem(nextKeys.publicKey, "spki");

  try {
    process.env.REV4_GRANT_KEY_ID = oldId;
    delete process.env.REV4_GRANT_PUBLIC_KEYRING_JSON;
    const oldGrant = makeRunGrant(crypto.randomUUID(), crypto.randomUUID());

    process.env.REV4_GRANT_KEY_ID = nextId;
    process.env.REV4_GRANT_PRIVATE_KEY_PEM_B64 = nextPrivate;
    process.env.REV4_GRANT_PUBLIC_KEY_PEM_B64 = nextPublic;
    process.env.REV4_GRANT_PUBLIC_KEYRING_JSON = JSON.stringify({
      [oldId]: oldPublic,
      [nextId]: nextPublic,
    });
    const nextGrant = makeRunGrant(crypto.randomUUID(), crypto.randomUUID());

    assert.equal(verifyRev4RunGrantSignature(oldGrant), true);
    assert.equal(verifyRev4RunGrantSignature(nextGrant), true);

    process.env.REV4_GRANT_PUBLIC_KEYRING_JSON = JSON.stringify({
      [nextId]: nextPublic,
    });
    assert.equal(verifyRev4RunGrantSignature(oldGrant), false);
    assert.equal(verifyRev4RunGrantSignature(nextGrant), true);

    process.env.REV4_GRANT_PUBLIC_KEYRING_JSON = "{";
    assert.throws(
      () => verifyRev4RunGrantSignature(nextGrant),
      Rev4GrantKeyConfigurationError,
    );
  } finally {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test(
  "Rev4 async step reservations survive repository restart and exact failures replay once",
  { skip: pgSkip },
  async () => {
    const db = PostgresDatabase.getInstance();
    // A second pool stands in for the restarted System process.
    const restartDatabase = new PostgresDatabase();
    const restartedRepository = new Rev4GrantExecutionRepository(
      restartDatabase,
    );
    const jti = crypto.randomUUID();
    const runId = crypto.randomUUID();
    const stepId = crypto.randomUUID();
    const grantHash = sha256(`grant:${crypto.randomUUID()}`);
    const requestHash = `request:${crypto.randomUUID()}`;
    const pendingEntries = {
      version: 3,
      entries: [
        {
          stepId,
          requestHash,
          status: "pending",
          claimedAt: new Date().toISOString(),
        },
      ],
    };

    await db.run(
      `INSERT INTO rev4_tool_receipts (jti, run_id, request_hash, receipt_json, created_at)
     VALUES (?, ?, ?, ?, ?)`,
      [
        jti,
        runId,
        grantHash,
        JSON.stringify(pendingEntries),
        new Date().toISOString(),
      ],
    );

    try {
      let providerCallsAfterRestart = 0;
      const recoveredReservation =
        await restartedRepository.executeBudgetedStepAsync({
          jti,
          runId,
          grantHash,
          stepId,
          requestHash,
          toolBudget: 1,
          waitTimeoutMs: 0,
          execute: async () => {
            providerCallsAfterRestart += 1;
            return { status: "unexpected" };
          },
          parseReceipt: (receipt) => receipt,
          onError: () => ({ status: "failed" }),
        });
      assert.deepEqual(recoveredReservation, { rejected: "in_progress" });
      assert.equal(providerCallsAfterRestart, 0);

      const failedStep = {
        jti: crypto.randomUUID(),
        runId,
        grantHash: sha256(`grant:${crypto.randomUUID()}`),
        stepId: crypto.randomUUID(),
        requestHash: `request:${crypto.randomUUID()}`,
        toolBudget: 1,
        waitTimeoutMs: 0,
        parseReceipt: (receipt) => receipt,
        onError: () => ({ status: "failed", code: "CONNECTOR_FAILED" }),
      };
      let failedProviderCalls = 0;
      const firstFailure = await restartedRepository.executeBudgetedStepAsync({
        ...failedStep,
        execute: async () => {
          failedProviderCalls += 1;
          throw new Error("fixture provider failure");
        },
      });
      assert.deepEqual(firstFailure, {
        receipt: { status: "failed", code: "CONNECTOR_FAILED" },
        replayed: false,
      });

      const replayedFailure =
        await restartedRepository.executeBudgetedStepAsync({
          ...failedStep,
          execute: async () => {
            failedProviderCalls += 1;
            return { status: "unexpected" };
          },
        });
      assert.deepEqual(replayedFailure, {
        receipt: { status: "failed", code: "CONNECTOR_FAILED" },
        replayed: true,
      });
      assert.equal(failedProviderCalls, 1);

      const changedRetry = await restartedRepository.executeBudgetedStepAsync({
        ...failedStep,
        requestHash: `changed:${crypto.randomUUID()}`,
        execute: async () => {
          failedProviderCalls += 1;
          return { status: "unexpected" };
        },
      });
      assert.deepEqual(changedRetry, { rejected: "grant_mismatch" });
      assert.equal(failedProviderCalls, 1);
    } finally {
      await db.run("DELETE FROM rev4_tool_receipts WHERE run_id = ?", [runId]);
      await restartDatabase.close();
    }
  },
);

test(
  "Rev4 startup recovery terminalizes interrupted runs without replaying providers",
  { skip: pgSkip },
  async () => {
    const db = PostgresDatabase.getInstance();
    const repository = new Rev4ConversationRepository(db, undefined);
    const ownerId = testUserId;
    const deviceId = crypto.randomUUID();
    const pendingJti = crypto.randomUUID();
    const now = new Date().toISOString();
    const firstText = "replay after restart";
    const firstConversation = await repository.createConversation(ownerId);
    const firstInputHash = crypto
      .createHash("sha256")
      .update(
        JSON.stringify({
          conversationId: firstConversation.id,
          text: firstText,
          enableAudio: false,
        }),
        "utf8",
      )
      .digest("hex");
    const { run: firstRun } = await repository.createRun({
      ownerId,
      deviceId,
      conversationId: firstConversation.id,
      idempotencyKey: "interrupted-run-replay",
      inputHash: firstInputHash,
      text: firstText,
    });
    await repository.appendEvent(firstRun.id, {
      contractVersion: "r4-ipc/0.2",
      runId: firstRun.id,
      epoch: firstRun.epoch,
      seq: 1,
      timestamp: now,
      type: "run.state",
      data: { state: "accepted" },
    });
    await repository.appendEvent(firstRun.id, {
      contractVersion: "r4-ipc/0.2",
      runId: firstRun.id,
      epoch: firstRun.epoch,
      seq: 2,
      timestamp: now,
      type: "run.state",
      data: { state: "running" },
    });
    await db.run(
      `INSERT INTO rev4_tool_receipts (jti, run_id, request_hash, receipt_json, created_at)
     VALUES (?, ?, ?, ?, ?)`,
      [
        pendingJti,
        firstRun.id,
        sha256(`grant:${pendingJti}`),
        JSON.stringify({
          version: 3,
          entries: [
            {
              stepId: crypto.randomUUID(),
              requestHash: `request:${pendingJti}`,
              status: "pending",
              claimedAt: now,
            },
          ],
        }),
        now,
      ],
    );

    const finalText = "คำตอบที่บันทึกแล้ว";
    const finalConversation = await repository.createConversation(ownerId);
    const { run: finalRun } = await repository.createRun({
      ownerId,
      deviceId,
      conversationId: finalConversation.id,
      idempotencyKey: "interrupted-run-after-final",
      inputHash: sha256("final-run-hash"),
      text: "request before crash",
    });
    await repository.appendEvent(finalRun.id, {
      contractVersion: "r4-ipc/0.2",
      runId: finalRun.id,
      epoch: finalRun.epoch,
      seq: 1,
      timestamp: now,
      type: "run.state",
      data: { state: "accepted" },
    });
    await repository.appendEvent(finalRun.id, {
      contractVersion: "r4-ipc/0.2",
      runId: finalRun.id,
      epoch: finalRun.epoch,
      seq: 2,
      timestamp: now,
      type: "run.state",
      data: { state: "running" },
    });
    await repository.appendEvent(finalRun.id, {
      contractVersion: "r4-ipc/0.2",
      runId: finalRun.id,
      epoch: finalRun.epoch,
      seq: 3,
      timestamp: now,
      type: "text.final",
      data: { text: finalText },
    });

    const completedConversation = await repository.createConversation(ownerId);
    const { run: completedRun } = await repository.createRun({
      ownerId,
      deviceId,
      conversationId: completedConversation.id,
      idempotencyKey: "interrupted-run-after-response-completed",
      inputHash: sha256("completed-run-hash"),
      text: "request before terminal state",
    });
    for (const [index, event] of [
      {
        type: "run.state",
        data: { state: "accepted" },
      },
      {
        type: "run.state",
        data: { state: "running" },
      },
      {
        type: "text.final",
        data: { text: "completed response" },
      },
      {
        type: "response.completed",
        data: { messageId: completedRun.userMessageId },
      },
    ].entries()) {
      await repository.appendEvent(completedRun.id, {
        contractVersion: "r4-ipc/0.2",
        runId: completedRun.id,
        epoch: completedRun.epoch,
        seq: index + 1,
        timestamp: now,
        ...event,
      });
    }

    const restartedDatabase = new PostgresDatabase();
    const restartedRepository = new Rev4ConversationRepository(
      restartedDatabase,
      undefined,
    );
    let providerCalls = 0;
    const service = new Rev4ConversationService(restartedRepository, {
      executeRun: async () => {
        providerCalls += 1;
      },
    });

    try {
      // Recovery is database-wide; leftovers from other files only add to it.
      const recovered = await service.recoverInterruptedRuns();
      assert.ok(recovered.failed >= 1 && recovered.completed >= 2);
      assert.equal(
        (await restartedRepository.getRun(ownerId, firstRun.id)).state,
        "failed",
      );
      assert.equal(
        (await restartedRepository.getRun(ownerId, firstRun.id)).errorCode,
        "RUN_INTERRUPTED",
      );
      assert.equal(
        (await restartedRepository.getRun(ownerId, finalRun.id)).state,
        "completed",
      );
      assert.equal(
        (await restartedRepository.getRun(ownerId, completedRun.id)).state,
        "completed",
      );

      const retry = await service.submitMessage(
        { ownerId, deviceId, sessionId: crypto.randomUUID() },
        firstConversation.id,
        "interrupted-run-replay",
        firstText,
      );
      assert.equal(retry.runId, firstRun.id);
      assert.equal(retry.state, "failed");
      assert.equal(retry.replayed, true);
      assert.equal(providerCalls, 0);

      const pending = await db.get(
        "SELECT receipt_json FROM rev4_tool_receipts WHERE jti = ?",
        [pendingJti],
      );
      assert.equal(
        JSON.parse(pending.receipt_json).entries[0].status,
        "pending",
      );

      for (const run of [firstRun, finalRun, completedRun]) {
        const validator = new Rev4EventStreamValidator(run.id, run.epoch, 1, {
          expectedMessageId: run.userMessageId,
        });
        for (const row of await restartedRepository.listEvents(
          ownerId,
          run.id,
          0,
        )) {
          validator.accept(row.event);
        }
        validator.assertComplete();
      }
      const finalEvents = (
        await restartedRepository.listEvents(ownerId, finalRun.id, 0)
      ).map((row) => row.event);
      assert.deepEqual(
        finalEvents.slice(-2).map((event) => event.type),
        ["response.completed", "run.state"],
      );
      assert.equal(finalEvents.at(-1).data.state, "completed");
    } finally {
      // Runs and conversations go with the test owner after this file.
      await db.run("DELETE FROM rev4_tool_receipts WHERE jti = ?", [
        pendingJti,
      ]);
      await restartedDatabase.close();
    }
  },
);

test("System API bind host defaults to loopback and rejects non-loopback interfaces", () => {
  assert.equal(resolveSystemBindHost(undefined), "127.0.0.1");
  assert.equal(resolveSystemBindHost(" localhost "), "localhost");
  assert.equal(resolveSystemBindHost("::1"), "::1");
  for (const host of ["0.0.0.0", "::", "192.168.1.20", "api.example.com"]) {
    assert.throws(() => resolveSystemBindHost(host, false), /loopback/u);
  }
  assert.equal(resolveSystemBindHost(undefined, true), "0.0.0.0");
  assert.equal(resolveSystemBindHost("::", true), "::");
});

const ipcSchema = JSON.parse(
  fs.readFileSync(
    path.resolve(
      process.cwd(),
      "packages/contracts/schemas/rev4/r4-ipc-0.2.schema.json",
    ),
    "utf8",
  ),
);
const ipcAjv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ipcAjv);
ipcAjv.addSchema(ipcSchema);
const validateDraftToolReceipt = ipcAjv.getSchema(
  `${ipcSchema.$id}#/$defs/ToolReceipt`,
);
assert.ok(validateDraftToolReceipt);

function makeRunGrant(runId, requestId) {
  return signRev4RunGrant({
    contractVersion: "r4-ipc/0.2",
    issuer: "rev4-system",
    audience: "rev4-ai-core",
    runId,
    requestId,
    ownerId: testUserId,
    deviceId: testDeviceId,
    epoch: 1,
    tools: ["agenda.today.read"],
    serviceScopes: ["agenda.today.read"],
    toolBudget: 3,
    issuedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 60000).toISOString(),
    jti: crypto.randomUUID(),
  });
}

function makeSystemPortTestController(agendaExecutor) {
  const activeSessionId = crypto.randomUUID();
  const sessions = {
    isSessionActive: (sessionId, ownerId, deviceId) =>
      sessionId === activeSessionId &&
      ownerId === testUserId &&
      deviceId === testDeviceId,
  };
  const runs = { getActiveSessionId: () => activeSessionId };
  const conversations = {
    getRun: (ownerId, runId) => ({
      id: runId,
      ownerId,
      deviceId: testDeviceId,
      epoch: 1,
      state: "running",
    }),
  };
  return new Rev4SystemPortController(
    agendaExecutor,
    undefined,
    undefined,
    undefined,
    undefined,
    conversations,
    runs,
    sessions,
  );
}

function resignRunGrant(grant) {
  const claims = { ...grant };
  delete claims.keyId;
  delete claims.signature;
  return signRev4RunGrant(claims);
}

test(
  "Rev4 System: ProfilesRepository CRUD and patching",
  { skip: pgSkip },
  async () => {
    const repo = new ProfilesRepository();

    // The Supabase sign-up trigger creates the profile row with the account.
    assert.equal((await repo.get(testUserId))?.id, testUserId);

    // Create
    const profile = await repo.upsert(testUserId, {
      display_name: "นายทดสอบ สมมุติ",
      avatar_url: "https://example.com/avatar.png",
      timezone: "Asia/Bangkok",
      locale: "th-TH",
    });
    assert.equal(profile.id, testUserId);
    assert.equal(profile.display_name, "นายทดสอบ สมมุติ");
    assert.equal(profile.timezone, "Asia/Bangkok");
    await assert.rejects(
      repo.patch(testUserId, { timezone: "Mars/Olympus" }),
      /INVALID_TIMEZONE/,
    );
    await assert.rejects(
      repo.patch(testUserId, { locale: "not_a_locale" }),
      /INVALID_LOCALE/,
    );

    // Patch
    const patched = await repo.patch(testUserId, {
      display_name: "นายทดสอบ อัปเดต",
    });
    assert.equal(patched?.display_name, "นายทดสอบ อัปเดต");
  },
);

test(
  "Rev4 System: TasksRepository CRUD, idempotency, versioning, and getTodayTasks",
  { skip: pgSkip },
  async () => {
    const repo = new TasksRepository();
    const idempotency = { key: crypto.randomUUID(), hash: "c".repeat(64) };

    // 1. Create task with idempotency key
    const t1 = await repo.create(
      testUserId,
      {
        title: "ส่งเอกสารสรุปโครงการ",
        description: "ต้องเสร็จก่อนเที่ยง",
        priority: "high",
        due_date: "2026-10-10",
      },
      idempotency,
    );
    assert.equal(t1.title, "ส่งเอกสารสรุปโครงการ");
    assert.equal(t1.status, "todo");
    assert.equal(t1.priority, "high");
    assert.equal(t1.version, 1);

    // 2. Duplicate idempotency returns exact same task
    const t1Dup = await repo.create(
      testUserId,
      { title: "ส่งเอกสารสรุปโครงการ", due_date: "2026-10-10" },
      idempotency,
    );
    assert.equal(t1Dup.id, t1.id);

    // 3. Patch task and optimistic lock
    const patched = await repo.patch(testUserId, t1.id, { status: "doing" }, 1);
    assert.equal(patched?.status, "doing");
    assert.equal(patched?.version, 2);

    // Version conflict on stale expected_version
    await assert.rejects(
      repo.patch(testUserId, t1.id, { status: "done" }, 1),
      /VERSION_CONFLICT/,
    );

    // 4. Create another task
    await repo.create(testUserId, {
      title: "โทรศัพท์ติดต่อลูกค้า",
      priority: "medium",
      due_date: "2026-10-10",
    });

    // 5. Query today tasks
    const todayTasks = await repo.getTodayTasks(testUserId, "2026-10-10");
    assert.equal(todayTasks.length, 2);
    assert.ok(todayTasks.some((t) => t.title === "ส่งเอกสารสรุปโครงการ"));
    assert.ok(todayTasks.some((t) => t.title === "โทรศัพท์ติดต่อลูกค้า"));

    // 6. List with pagination
    const list = await repo.list(testUserId, { limit: 10 });
    assert.equal(list.length, 2);
  },
);

test(
  "Rev4 System: EventsRepository CRUD, interval overlap, and versioning",
  { skip: pgSkip },
  async () => {
    const repo = new EventsRepository();

    const ev1 = await repo.create(testUserId, {
      title: "ประชุมวางแผน Q4",
      description: "ห้องประชุมใหญ่ หรือออนไลน์",
      start_at: "2026-10-10T09:00:00+07:00",
      end_at: "2026-10-10T10:30:00+07:00",
      location: "ห้อง A101",
    });
    assert.equal(ev1.title, "ประชุมวางแผน Q4");
    assert.equal(ev1.version, 1);

    const ev2 = await repo.create(testUserId, {
      title: "ทานข้าวเที่ยงกับทีม",
      start_at: "2026-10-10T12:00:00+07:00",
      end_at: "2026-10-10T13:00:00+07:00",
    });
    assert.equal(ev2.version, 1);

    const ev3 = await repo.create(testUserId, {
      title: "เตือนส่งเอกสาร",
      start_at: "2026-10-10T14:00:00+07:00",
      end_at: null,
    });
    assert.equal(ev3.end_at, null);

    // Query today's events
    const todayEvents = await repo.getTodayEvents(
      testUserId,
      "2026-10-10T00:00:00Z",
      "2026-10-10T23:59:59Z",
    );
    assert.equal(todayEvents.length, 3);

    // Patch
    const patched = await repo.patch(
      testUserId,
      ev1.id,
      { location: "Google Meet" },
      1,
    );
    assert.equal(patched?.location, "Google Meet");
    assert.equal(patched?.version, 2);
  },
);

test(
  "Rev4 System: NotesRepository CRUD and search",
  { skip: pgSkip },
  async () => {
    const repo = new NotesRepository();
    const ids = async (query) =>
      (await repo.search(testUserId, query)).map((item) => item.id);

    const n1 = await repo.create(testUserId, {
      title: "บันทึกไอเดียฟีเจอร์",
      content: "รองรับการสนทนาภาษาไทยด้วย Typhoon และ Live2D",
    });
    assert.equal(n1.title, "บันทึกไอเดียฟีเจอร์");

    // Search
    assert.deepEqual(await ids("Typhoon"), [n1.id]);

    // Substring search keeps Thai substrings and short queries.
    assert.deepEqual(await ids("ภาษาไทย"), [n1.id]);
    assert.deepEqual(await ids("Ty"), [n1.id]);
    assert.deepEqual(await ids('Typhoon "'), []);

    const updated = await repo.patch(testUserId, n1.id, {
      content: "เปลี่ยนเป็นบันทึกธรรมดา",
    });
    assert.ok(updated);
    assert.deepEqual(await ids("Typhoon"), []);
    assert.deepEqual(await ids("ธรรมดา"), [n1.id]);

    assert.equal(await repo.delete(testUserId, n1.id), true);
    assert.deepEqual(await ids("ธรรมดา"), []);
  },
);

test(
  "Rev4 System: AgendaExecutor produces bounded typed result",
  { skip: pgSkip },
  async () => {
    const executor = new AgendaExecutor();

    await assert.rejects(
      executor.executeTodayAgenda({
        ownerId: testUserId,
        referenceNow: "2026-10-10T03:00:00Z",
        timezone: "Mars/Olympus",
      }),
      /INVALID_TIMEZONE/,
    );

    const result = await executor.executeTodayAgenda({
      ownerId: testUserId,
      referenceNow: "2026-10-10T03:00:00Z",
      timezone: "Asia/Bangkok",
    });

    assert.equal(result.date, "2026-10-10");
    assert.equal(result.timezone, "Asia/Bangkok");
    assert.ok(result.tasks.length >= 2);
    assert.ok(result.events.length >= 2);

    // Check no forbidden sensitive fields leaked (no description in agenda receipt per Rev4 spec)
    for (const t of result.tasks) {
      assert.ok(!("description" in t));
    }
  },
);

test(
  "Rev4 System: conversations persist messages, enforce owner and idempotency, and journal events",
  { skip: pgSkip },
  async () => {
    const db = PostgresDatabase.getInstance();
    const repository = new Rev4ConversationRepository(db);
    const conversation = await repository.createConversation(testUserId);
    const runStart = {
      ownerId: testUserId,
      deviceId: testDeviceId,
      conversationId: conversation.id,
      idempotencyKey: "turn-1",
      inputHash: sha256("same-input-hash"),
      text: "วันนี้มีงานอะไร",
    };
    const created = await repository.createRun(runStart);
    assert.equal(created.created, true);
    assert.equal((await repository.createRun(runStart)).created, false);
    await assert.rejects(
      repository.createRun({ ...runStart, inputHash: sha256("changed-input") }),
      /different input/,
    );
    await assert.rejects(
      repository.listMessages(otherOwnerId, conversation.id),
      /Conversation not found/,
    );
    assert.equal(
      (await repository.listMessages(testUserId, conversation.id)).length,
      1,
    );

    const event = {
      contractVersion: "r4-ipc/0.2",
      runId: created.run.id,
      epoch: 1,
      seq: 1,
      type: "run.state",
      data: { state: "accepted" },
    };
    assert.equal(await repository.appendEvent(created.run.id, event), true);
    assert.equal(await repository.appendEvent(created.run.id, event), false);
    const listed = await repository.listEvents(testUserId, created.run.id, 0);
    assert.equal(listed.length, 1);
    assert.equal(typeof listed[0].event.timestamp, "string");

    const stored = await db.get(
      "SELECT event_json, created_at FROM rev4_run_events WHERE run_id = ? AND seq = 1",
      [created.run.id],
    );
    const legacyEvent = JSON.parse(stored.event_json);
    delete legacyEvent.timestamp;
    const legacyJson = JSON.stringify(legacyEvent);
    await db.run(
      "UPDATE rev4_run_events SET event_json = ?, event_bytes = ? WHERE run_id = ? AND seq = 1",
      [legacyJson, Buffer.byteLength(legacyJson), created.run.id],
    );
    assert.equal(
      (await repository.listEvents(testUserId, created.run.id, 0))[0].event
        .timestamp,
      stored.created_at,
      "legacy events reuse their persisted journal timestamp",
    );
  },
);

test("Rev4 System: AudioCacheService stores and retrieves chunks with TTL", () => {
  const cache = new AudioCacheService();
  const dummyWav = Buffer.from([
    0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00,
  ]);
  const scope = {
    ownerId: testUserId,
    sessionId: crypto.randomUUID(),
    conversationId: crypto.randomUUID(),
    messageId: crypto.randomUUID(),
  };

  const audioId = cache.store(dummyWav, scope, {
    durationMs: 1200,
    sampleRate: 24000,
  });
  assert.ok(audioId);

  assert.equal(cache.get(audioId, "another-owner", scope.sessionId), null);
  assert.equal(cache.get(audioId, testUserId, "another-session"), null);
  const retrieved = cache.get(audioId, testUserId, scope.sessionId);
  assert.ok(retrieved);
  assert.equal(retrieved.mime, "audio/wav");
  assert.equal(retrieved.durationMs, 1200);
  assert.equal(retrieved.sampleRate, 24000);
  assert.equal(retrieved.conversationId, scope.conversationId);
  assert.deepEqual(retrieved.bytes, dummyWav);

  const originalNow = Date.now;
  try {
    Date.now = () => originalNow() + 15 * 60 * 1000 + 1;
    assert.equal(cache.get(audioId, testUserId, scope.sessionId), null);
  } finally {
    Date.now = originalNow;
  }
});

test(
  "Rev4 System: Rev4SystemPortController accepts only the scoped agenda read",
  { skip: pgSkip },
  async () => {
    const agendaExecutor = new AgendaExecutor();
    const controller = makeSystemPortTestController(agendaExecutor);

    const runId = crypto.randomUUID();
    const stepId = crypto.randomUUID();
    const requestId = crypto.randomUUID();
    const grant = makeRunGrant(runId, requestId);
    const expectedAgendaDate = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Bangkok",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(grant.issuedAt));

    // Seed agenda rows for the grant's date; the fixed-date repository fixtures
    // above intentionally cover 2026-10-10 and must not drive this live-date test.
    const tasks = new TasksRepository();
    await tasks.create(testUserId, {
      title: `controller agenda task one ${crypto.randomUUID()}`,
      due_date: expectedAgendaDate,
    });
    await tasks.create(testUserId, {
      title: `controller agenda task two ${crypto.randomUUID()}`,
      due_date: expectedAgendaDate,
    });
    const events = new EventsRepository();
    await events.create(testUserId, {
      title: `controller agenda event one ${crypto.randomUUID()}`,
      start_at: `${expectedAgendaDate}T09:00:00+07:00`,
      end_at: `${expectedAgendaDate}T09:30:00+07:00`,
    });
    await events.create(testUserId, {
      title: `controller agenda event open ${crypto.randomUUID()}`,
      start_at: `${expectedAgendaDate}T14:00:00+07:00`,
      end_at: null,
    });

    // 1. Authorized execute-tool (agenda.today.read)
    const validReceipt = await controller.executeTool({
      proposal: {
        runId,
        stepId,
        epoch: 1,
        executorKey: "agenda.today.read",
        schemaVersion: "1",
        arguments: {},
      },
      grant,
    });

    const sameProposal = {
      runId,
      stepId,
      epoch: 1,
      executorKey: "agenda.today.read",
      schemaVersion: "1",
      arguments: {},
    };
    const replayedReceipt = await controller.executeTool({
      proposal: sameProposal,
      grant,
    });
    assert.deepEqual(replayedReceipt, validReceipt);

    const reusedJtiGrant = resignRunGrant({
      ...grant,
      ownerId: crypto.randomUUID(),
    });
    const reusedJtiReceipt = await controller.executeTool({
      proposal: sameProposal,
      grant: reusedJtiGrant,
    });
    assert.equal(reusedJtiReceipt.status, "rejected");
    assert.equal(reusedJtiReceipt.errorCode, "UNAUTHORIZED");

    const configuredPublicKey = process.env.REV4_GRANT_PUBLIC_KEY_PEM_B64;
    delete process.env.REV4_GRANT_PUBLIC_KEY_PEM_B64;
    try {
      await assert.rejects(
        controller.executeTool({ proposal: sameProposal, grant }),
        (error) => error.getStatus?.() === 503,
      );
    } finally {
      process.env.REV4_GRANT_PUBLIC_KEY_PEM_B64 = configuredPublicKey;
    }

    const secondBudgetedStep = await controller.executeTool({
      proposal: { ...sameProposal, stepId: crypto.randomUUID() },
      grant,
    });
    assert.equal(secondBudgetedStep.status, "succeeded");

    assert.equal(validReceipt.status, "succeeded");
    assert.equal(validReceipt.effect, "read");
    assert.ok(validReceipt.data);
    assert.equal(validReceipt.data.agenda_date, expectedAgendaDate);
    assert.ok(validReceipt.data.tasks.length >= 2);
    assert.equal(validateDraftToolReceipt(validReceipt), true);
    assert.equal(Rev4ToolReceiptSchema.safeParse(validReceipt).success, true);
    assert.ok(
      Buffer.byteLength(JSON.stringify(validReceipt), "utf8") <= 16 * 1024,
    );
    assert.ok(validReceipt.data.tasks.every((task) => !("id" in task)));
    assert.ok(validReceipt.data.events.every((event) => !("id" in event)));
    assert.ok(
      validReceipt.data.events.some((event) => event.end_at_local === null),
    );

    const forgedGrant = { ...grant, ownerId: crypto.randomUUID() };
    const forgedReceipt = await controller.executeTool({
      proposal: {
        runId,
        stepId,
        epoch: 1,
        executorKey: "agenda.today.read",
        schemaVersion: "1",
        arguments: {},
      },
      grant: forgedGrant,
    });
    assert.equal(forgedReceipt.status, "rejected");
    assert.equal(forgedReceipt.errorCode, "UNAUTHORIZED");

    const expiredGrant = resignRunGrant({
      ...grant,
      issuedAt: new Date(Date.now() - 120000).toISOString(),
      expiresAt: new Date(Date.now() - 60000).toISOString(),
    });
    const expiredReceipt = await controller.executeTool({
      proposal: {
        runId,
        stepId,
        epoch: 1,
        executorKey: "agenda.today.read",
        schemaVersion: "1",
        arguments: {},
      },
      grant: expiredGrant,
    });
    assert.equal(expiredReceipt.status, "rejected");
    assert.equal(expiredReceipt.errorCode, "RUN_EXPIRED");

    const longGrant = resignRunGrant({
      ...grant,
      issuedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 10 * 60 * 1000 + 1).toISOString(),
    });
    const longGrantReceipt = await controller.executeTool({
      proposal: {
        runId,
        stepId,
        epoch: 1,
        executorKey: "agenda.today.read",
        schemaVersion: "1",
        arguments: {},
      },
      grant: longGrant,
    });
    assert.equal(longGrantReceipt.status, "rejected");
    assert.equal(longGrantReceipt.errorCode, "RUN_EXPIRED");

    const futureGrant = resignRunGrant({
      ...grant,
      issuedAt: new Date(Date.now() + 31 * 1000).toISOString(),
      expiresAt: new Date(Date.now() + 60 * 1000).toISOString(),
    });
    const futureGrantReceipt = await controller.executeTool({
      proposal: {
        runId,
        stepId,
        epoch: 1,
        executorKey: "agenda.today.read",
        schemaVersion: "1",
        arguments: {},
      },
      grant: futureGrant,
    });
    assert.equal(futureGrantReceipt.status, "rejected");
    assert.equal(futureGrantReceipt.errorCode, "RUN_EXPIRED");

    const mismatchedGrant = makeRunGrant(crypto.randomUUID(), requestId);
    const mismatchedReceipt = await controller.executeTool({
      proposal: {
        runId,
        stepId,
        epoch: 1,
        executorKey: "agenda.today.read",
        schemaVersion: "1",
        arguments: {},
      },
      grant: mismatchedGrant,
    });
    assert.equal(mismatchedReceipt.status, "rejected");
    assert.equal(mismatchedReceipt.errorCode, "UNAUTHORIZED");

    const noScopeGrant = resignRunGrant({
      ...grant,
      tools: [],
      serviceScopes: [],
    });
    const noScopeReceipt = await controller.executeTool({
      proposal: {
        runId,
        stepId,
        epoch: 1,
        executorKey: "agenda.today.read",
        schemaVersion: "1",
        arguments: {},
      },
      grant: noScopeGrant,
    });
    assert.equal(noScopeReceipt.status, "rejected");
    assert.equal(noScopeReceipt.errorCode, "TOOL_NOT_ALLOWED");

    // 2. Tool not allowed
    await assert.rejects(
      controller.executeTool({
        proposal: {
          runId,
          stepId,
          epoch: 1,
          executorKey: "tasks.create",
          schemaVersion: "1",
          arguments: {},
        },
        grant: makeRunGrant(runId, requestId),
      }),
      (error) => error.getStatus?.() === 400,
    );

    await assert.rejects(
      controller.executeTool({
        proposal: {
          runId,
          stepId,
          epoch: 1,
          executorKey: "agenda.today.read",
          schemaVersion: "1",
          arguments: {},
          unexpected: true,
        },
        grant: makeRunGrant(runId, requestId),
      }),
      (error) => error.getStatus?.() === 400,
    );
  },
);

test(
  "Rev4 System: multi-step read tools are narrowly scoped and budgeted per grant",
  { skip: pgSkip },
  async () => {
    const controller = makeSystemPortTestController(new AgendaExecutor());
    const runId = crypto.randomUUID();
    const requestId = crypto.randomUUID();
    const stepGrant = resignRunGrant({
      ...makeRunGrant(runId, requestId),
      tools: ["tasks.today.read", "events.today.read", "agenda.today.read"],
      serviceScopes: [
        "tasks.today.read",
        "events.today.read",
        "agenda.today.read",
      ],
      toolBudget: 2,
    });
    const tasksProposal = {
      runId,
      stepId: crypto.randomUUID(),
      epoch: 1,
      executorKey: "tasks.today.read",
      schemaVersion: "1",
      arguments: {},
    };
    const eventsProposal = {
      ...tasksProposal,
      stepId: crypto.randomUUID(),
      executorKey: "events.today.read",
    };
    const tasksReceipt = await controller.executeTool({
      proposal: tasksProposal,
      grant: stepGrant,
    });
    const eventsReceipt = await controller.executeTool({
      proposal: eventsProposal,
      grant: stepGrant,
    });
    assert.equal(tasksReceipt.executorKey, "tasks.today.read");
    assert.equal("events" in tasksReceipt.data, false);
    assert.equal(eventsReceipt.executorKey, "events.today.read");
    assert.equal("tasks" in eventsReceipt.data, false);
    assert.deepEqual(
      await controller.executeTool({
        proposal: tasksProposal,
        grant: stepGrant,
      }),
      tasksReceipt,
      "same step retries must replay the exact receipt",
    );

    const overBudget = await controller.executeTool({
      proposal: {
        ...tasksProposal,
        stepId: crypto.randomUUID(),
        executorKey: "agenda.today.read",
      },
      grant: stepGrant,
    });
    assert.equal(overBudget.status, "rejected");
    assert.equal(overBudget.errorCode, "TOOL_BUDGET_EXCEEDED");
  },
);

test(
  "Rev4 System: agenda receipts stay under the 16 KiB byte budget",
  { skip: pgSkip },
  async () => {
    const overLimitAgenda = {
      executeTodayAgenda: () => ({
        date: "2026-10-10",
        timezone: "Asia/Bangkok",
        tasks: Array.from({ length: 100 }, (_unused, index) => ({
          id: crypto.randomUUID(),
          title: "ง".repeat(index === 1 ? 201 : 200),
          status: "todo",
          priority: "high",
          due_date: "2026-10-10",
          due_at: null,
        })),
        events: Array.from({ length: 100 }, () => ({
          id: crypto.randomUUID(),
          title: "ก".repeat(200),
          start_at: "2026-10-10T10:00:00+07:00",
          end_at: null,
        })),
        truncated: { tasks: false, events: false },
      }),
    };
    const controller = makeSystemPortTestController(overLimitAgenda);
    const runId = crypto.randomUUID();
    const stepId = crypto.randomUUID();
    const grant = makeRunGrant(runId, crypto.randomUUID());

    const receipt = await controller.executeTool({
      proposal: {
        runId,
        stepId,
        epoch: 1,
        executorKey: "agenda.today.read",
        schemaVersion: "1",
        arguments: {},
      },
      grant,
    });

    assert.ok(Buffer.byteLength(JSON.stringify(receipt), "utf8") <= 16 * 1024);
    assert.equal(receipt.data.truncated.tasks, true);
    assert.equal(receipt.data.truncated.events, true);
    assert.ok(receipt.data.tasks.length > 0);
    assert.ok(receipt.data.events.length > 0);
    assert.ok(receipt.data.tasks.length < 100);
    assert.ok(receipt.data.events.length < 100);
  },
);
