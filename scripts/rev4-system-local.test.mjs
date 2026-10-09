import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import crypto from "node:crypto";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { Rev4ToolReceiptSchema } from "@secretary/contracts";

const testDbDirectory = path.resolve(process.cwd(), ".cache", "test-dbs");
fs.mkdirSync(testDbDirectory, { recursive: true });
const testDbPath = path.join(
  testDbDirectory,
  `rev4-system-${process.pid}-${crypto.randomUUID()}.db`,
);
process.env.LOCAL_DB_PATH = testDbPath;
const grantKeys = crypto.generateKeyPairSync("ed25519");
process.env.REV4_GRANT_KEY_ID = "test-ed25519-v1";
process.env.REV4_GRANT_PRIVATE_KEY_PEM_B64 = Buffer.from(
  grantKeys.privateKey.export({ type: "pkcs8", format: "pem" }),
).toString("base64");
process.env.REV4_GRANT_PUBLIC_KEY_PEM_B64 = Buffer.from(
  grantKeys.publicKey.export({ type: "spki", format: "pem" }),
).toString("base64");

// Import compiled modules
const { LocalDatabase } =
  await import("../apps/api/dist/local-data/database.js");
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
const { LocalSessionService } =
  await import("../apps/api/dist/local-auth/local-session.service.js");
const { Rev4ConversationRepository } = await import(
  "../apps/api/dist/assistant-runtime/rev4-conversation.repository.js"
);
const { AudioCacheService } =
  await import("../apps/api/dist/assistant-runtime/audio-cache.service.js");
const { Rev4SystemPortController } =
  await import("../apps/api/dist/assistant-runtime/rev4-system-port.controller.js");
const { signRev4RunGrant } =
  await import("../apps/api/dist/assistant-runtime/rev4-grant-signature.js");

const testUserId = "10000000-0000-4000-8000-000000000001";
const testDeviceId = "30000000-0000-4000-8000-000000000001";
const ipcSchema = JSON.parse(
  fs.readFileSync(
    path.resolve(
      process.cwd(),
      "packages/contracts/schemas/rev4/r4-ipc-0.1.schema.json",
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
    issuer: "rev4-system",
    audience: "rev4-ai-core",
    runId,
    requestId,
    ownerId: testUserId,
    deviceId: testDeviceId,
    epoch: 1,
    tools: ["agenda.today.read"],
    serviceScopes: ["agenda.today.read"],
    issuedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 60000).toISOString(),
    jti: crypto.randomUUID(),
  });
}

function resignRunGrant(grant) {
  const claims = { ...grant };
  delete claims.keyId;
  delete claims.signature;
  return signRev4RunGrant(claims);
}

test("Rev4 System: LocalDatabase initializes SQLite with WAL mode and schema", () => {
  const localDb = new LocalDatabase(testDbPath);
  assert.ok(localDb.db);

  // Check WAL mode
  const journalMode = localDb.db.prepare("PRAGMA journal_mode;").get();
  assert.equal(journalMode.journal_mode, "wal");

  // Check foreign keys
  const foreignKeys = localDb.db.prepare("PRAGMA foreign_keys;").get();
  assert.equal(foreignKeys.foreign_keys, 1);
});

test("Rev4 System: ProfilesRepository CRUD and patching", () => {
  const repo = new ProfilesRepository();

  // Initially null
  assert.equal(repo.get(testUserId), null);

  // Create
  const profile = repo.upsert(testUserId, {
    display_name: "นายทดสอบ สมมุติ",
    avatar_url: "https://example.com/avatar.png",
    timezone: "Asia/Bangkok",
    locale: "th-TH",
  });
  assert.equal(profile.id, testUserId);
  assert.equal(profile.display_name, "นายทดสอบ สมมุติ");
  assert.equal(profile.timezone, "Asia/Bangkok");
  assert.throws(
    () => repo.patch(testUserId, { timezone: "Mars/Olympus" }),
    /INVALID_TIMEZONE/,
  );
  assert.throws(
    () => repo.patch(testUserId, { locale: "not_a_locale" }),
    /INVALID_LOCALE/,
  );

  // Patch
  const patched = repo.patch(testUserId, { display_name: "นายทดสอบ อัปเดต" });
  assert.equal(patched?.display_name, "นายทดสอบ อัปเดต");
});

test("Rev4 System: TasksRepository CRUD, idempotency, versioning, and getTodayTasks", () => {
  const repo = new TasksRepository();
  const idempotencyKey = crypto.randomUUID();

  // 1. Create task with idempotency key
  const t1 = repo.create(testUserId, {
    title: "ส่งเอกสารสรุปโครงการ",
    description: "ต้องเสร็จก่อนเที่ยง",
    priority: "high",
    due_date: "2026-10-10",
    idempotencyKey,
  });
  assert.equal(t1.title, "ส่งเอกสารสรุปโครงการ");
  assert.equal(t1.status, "todo");
  assert.equal(t1.priority, "high");
  assert.equal(t1.version, 1);

  // 2. Duplicate idempotency returns exact same task
  const t1Dup = repo.create(testUserId, {
    title: "ส่งเอกสารสรุปโครงการ",
    due_date: "2026-10-10",
    idempotencyKey,
  });
  assert.equal(t1Dup.id, t1.id);

  // 3. Patch task and optimistic lock
  const patched = repo.patch(testUserId, t1.id, { status: "doing" }, 1);
  assert.equal(patched?.status, "doing");
  assert.equal(patched?.version, 2);

  // Version conflict on stale expected_version
  assert.throws(
    () => repo.patch(testUserId, t1.id, { status: "done" }, 1),
    /VERSION_CONFLICT/,
  );

  // 4. Create another task
  repo.create(testUserId, {
    title: "โทรศัพท์ติดต่อลูกค้า",
    priority: "medium",
    due_date: "2026-10-10",
  });

  // 5. Query today tasks
  const todayTasks = repo.getTodayTasks(testUserId, "2026-10-10");
  assert.equal(todayTasks.length, 2);
  assert.ok(todayTasks.some((t) => t.title === "ส่งเอกสารสรุปโครงการ"));
  assert.ok(todayTasks.some((t) => t.title === "โทรศัพท์ติดต่อลูกค้า"));

  // 6. List with pagination
  const list = repo.list(testUserId, { limit: 10 });
  assert.equal(list.length, 2);
});

test("Rev4 System: EventsRepository CRUD, interval overlap, and versioning", () => {
  const repo = new EventsRepository();

  const ev1 = repo.create(testUserId, {
    title: "ประชุมวางแผน Q4",
    description: "ห้องประชุมใหญ่ หรือออนไลน์",
    start_at: "2026-10-10T09:00:00+07:00",
    end_at: "2026-10-10T10:30:00+07:00",
    location: "ห้อง A101",
  });
  assert.equal(ev1.title, "ประชุมวางแผน Q4");
  assert.equal(ev1.version, 1);

  const ev2 = repo.create(testUserId, {
    title: "ทานข้าวเที่ยงกับทีม",
    start_at: "2026-10-10T12:00:00+07:00",
    end_at: "2026-10-10T13:00:00+07:00",
  });
  assert.equal(ev2.version, 1);

  const ev3 = repo.create(testUserId, {
    title: "เตือนส่งเอกสาร",
    start_at: "2026-10-10T14:00:00+07:00",
    end_at: null,
  });
  assert.equal(ev3.end_at, null);

  // Query today's events
  const todayEvents = repo.getTodayEvents(
    testUserId,
    "2026-10-10T00:00:00Z",
    "2026-10-10T23:59:59Z",
  );
  assert.equal(todayEvents.length, 3);

  // Patch
  const patched = repo.patch(
    testUserId,
    ev1.id,
    { location: "Google Meet" },
    1,
  );
  assert.equal(patched?.location, "Google Meet");
  assert.equal(patched?.version, 2);
});

test("Rev4 System: NotesRepository CRUD and search", () => {
  const repo = new NotesRepository();

  const n1 = repo.create(testUserId, {
    title: "บันทึกไอเดียฟีเจอร์",
    content: "รองรับการสนทนาภาษาไทยด้วย Typhoon และ Live2D",
  });
  assert.equal(n1.title, "บันทึกไอเดียฟีเจอร์");

  // Search
  const results = repo.search(testUserId, "Typhoon");
  assert.equal(results.length, 1);
  assert.equal(results[0].id, n1.id);
});

test("Rev4 System: AgendaExecutor produces bounded typed result", () => {
  const executor = new AgendaExecutor();

  assert.throws(
    () =>
      executor.executeTodayAgenda({
        ownerId: testUserId,
        referenceNow: "2026-10-10T03:00:00Z",
        timezone: "Mars/Olympus",
      }),
    /INVALID_TIMEZONE/,
  );

  const result = executor.executeTodayAgenda({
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
});

test("Rev4 System: LocalSessionService handles pairing codes and session revocation", () => {
  const sessionService = new LocalSessionService(LocalDatabase.getInstance());

  // 1. Generate pairing code
  const code = sessionService.createPairingCode(testUserId);
  assert.equal(code.length, 6);
  assert.throws(
    () => sessionService.redeemPairingCode(code, "dev_ios_001", "test-peer"),
    /INVALID_DEVICE_ID/,
  );

  // 2. Pair device
  const session = sessionService.redeemPairingCode(
    code,
    "30000000-0000-4000-8000-000000000002",
    "test-peer",
  );
  assert.ok(session);
  assert.equal(session.ownerId, testUserId);
  assert.equal(session.deviceId, "30000000-0000-4000-8000-000000000002");

  // Pairing code must be single-use
  assert.equal(
    sessionService.redeemPairingCode(
      code,
      "30000000-0000-4000-8000-000000000003",
      "test-peer",
    ),
    null,
  );

  // 3. Validate token
  const valid = sessionService.validateAccessToken(session.accessToken);
  assert.ok(valid);
  assert.equal(valid.ownerId, testUserId);

  // Refresh tokens rotate once and replaying a consumed refresh token revokes the family.
  const rotated = sessionService.rotateRefreshToken(session.refreshToken);
  assert.ok(rotated);
  assert.notEqual(rotated.refreshToken, session.refreshToken);
  assert.equal(sessionService.validateAccessToken(session.accessToken), null);
  assert.equal(sessionService.rotateRefreshToken(session.refreshToken), null);
  assert.equal(sessionService.validateAccessToken(rotated.accessToken), null);
});

test("Rev4 System: conversations persist messages, enforce owner and idempotency, and journal events", () => {
  const repository = new Rev4ConversationRepository(LocalDatabase.getInstance());
  const otherOwnerId = "10000000-0000-4000-8000-000000000099";
  const conversation = repository.createConversation(testUserId);
  const runStart = {
    ownerId: testUserId,
    deviceId: testDeviceId,
    conversationId: conversation.id,
    idempotencyKey: "turn-1",
    inputHash: "same-input-hash",
    text: "วันนี้มีงานอะไร",
  };
  const created = repository.createRun(runStart);
  assert.equal(created.created, true);
  assert.equal(repository.createRun(runStart).created, false);
  assert.throws(
    () => repository.createRun({ ...runStart, inputHash: "changed-input" }),
    /different input/,
  );
  assert.throws(
    () => repository.listMessages(otherOwnerId, conversation.id),
    /Conversation not found/,
  );
  assert.equal(repository.listMessages(testUserId, conversation.id).length, 1);

  const event = {
    contractVersion: "r4-ipc/0.1",
    runId: created.run.id,
    epoch: 1,
    seq: 1,
    type: "run.state",
    data: { state: "accepted" },
  };
  assert.equal(repository.appendEvent(created.run.id, event), true);
  assert.equal(repository.appendEvent(created.run.id, event), false);
  assert.equal(repository.listEvents(testUserId, created.run.id, 0).length, 1);
});

test("Rev4 System: AudioCacheService stores and retrieves chunks with TTL", () => {
  const cache = new AudioCacheService();
  const dummyWav = Buffer.from([
    0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00,
  ]);

  const audioId = cache.store(dummyWav, {
    mime: "audio/wav",
    durationMs: 1200,
  });
  assert.ok(audioId);

  const retrieved = cache.get(audioId);
  assert.ok(retrieved);
  assert.equal(retrieved.mime, "audio/wav");
  assert.equal(retrieved.durationMs, 1200);
  assert.deepEqual(retrieved.bytes, dummyWav);
});

test("Rev4 System: Rev4SystemPortController accepts only the scoped agenda read", async () => {
  const agendaExecutor = new AgendaExecutor();
  const controller = new Rev4SystemPortController(agendaExecutor);

  const runId = crypto.randomUUID();
  const stepId = crypto.randomUUID();
  const requestId = crypto.randomUUID();
  const grant = makeRunGrant(runId, requestId);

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

  const reusedGrantReceipt = await controller.executeTool({
    proposal: { ...sameProposal, stepId: crypto.randomUUID() },
    grant,
  });
  assert.equal(reusedGrantReceipt.status, "rejected");
  assert.equal(reusedGrantReceipt.errorCode, "UNAUTHORIZED");

  assert.equal(validReceipt.status, "succeeded");
  assert.equal(validReceipt.effect, "read");
  assert.ok(validReceipt.data);
  const expectedAgendaDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(grant.issuedAt));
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
});

test("Rev4 System: agenda receipts stay under the 16 KiB byte budget", async () => {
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
  const controller = new Rev4SystemPortController(overLimitAgenda, {
    get: () => ({ timezone: "Asia/Bangkok" }),
  });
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
});
