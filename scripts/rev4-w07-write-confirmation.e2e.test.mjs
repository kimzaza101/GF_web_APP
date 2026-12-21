import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { useIsolatedRev4Database } from "./rev4-test-db.mjs";

useIsolatedRev4Database("w07-write-confirm");

const grantKeys = crypto.generateKeyPairSync("ed25519");
const gatewayToken = "w07-write-confirmation-gateway-token-32bytes";
const internalToken = crypto.randomBytes(32).toString("base64url");

process.env.AI_GATEWAY_TOKEN = gatewayToken;
process.env.SYSTEM_INTERNAL_TOKEN = internalToken;
process.env.LOCAL_AI_WRITE_TOOLS_ENABLED = "true";
process.env.REV4_GRANT_KEY_ID = "w07-ed25519-key-v1";
process.env.REV4_GRANT_PRIVATE_KEY_PEM_B64 = Buffer.from(
  grantKeys.privateKey.export({ type: "pkcs8", format: "pem" }),
).toString("base64");
process.env.REV4_GRANT_PUBLIC_KEY_PEM_B64 = Buffer.from(
  grantKeys.publicKey.export({ type: "spki", format: "pem" }),
).toString("base64");

const { AppModule } = await import("../apps/api/dist/app.module.js");
const { LocalDatabase } =
  await import("../apps/api/dist/local-data/database.js");
const { LocalSessionService } =
  await import("../apps/api/dist/local-auth/local-session.service.js");
const { createGatewayApp } =
  await import("../infra/home-ai-gateway/src/app.mjs");
const { loadConfig } = await import("../infra/home-ai-gateway/src/config.mjs");
const { FakeModelProvider, HttpSystemPort } =
  await import("../infra/home-ai-gateway/src/rev4/index.mjs");

const OWNER_A = "70000000-0000-4000-8000-000000000001";
const DEVICE_A = "70000000-0000-4000-8000-000000000011";
const OTHER_CONVERSATION_ID = "70000000-0000-4000-8000-000000000099";

function createPairedAccessToken(sessions, ownerId, deviceId) {
  sessions.bindOwner(ownerId);
  const pairingCode = sessions.createPairingCode(ownerId);
  const paired = sessions.redeemPairingCode(
    pairingCode,
    deviceId,
    "W07 Browser",
    ownerId,
  );
  assert.ok(paired, "Expected paired session to be created");
  return paired.accessToken;
}

async function waitForRunCompletion(apiBaseUrl, token, runId, conversationId) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const res = await fetch(
      `${apiBaseUrl}/runs/${runId}?conversationId=${conversationId}`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    if (["completed", "failed", "cancelled"].includes(body.state)) {
      return body;
    }
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error(`Run ${runId} did not reach terminal state within 10s`);
}

async function sendChatAndWait(apiBaseUrl, token, conversationId, text) {
  const submitRes = await fetch(
    `${apiBaseUrl}/conversations/${conversationId}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "Idempotency-Key": crypto.randomUUID(),
      },
      body: JSON.stringify({
        text,
        enableAudio: false,
      }),
    },
  );
  assert.ok(
    [200, 201, 202].includes(submitRes.status),
    `Unexpected status ${submitRes.status}`,
  );
  const submitData = await submitRes.json();
  const status = await waitForRunCompletion(
    apiBaseUrl,
    token,
    submitData.runId,
    conversationId,
  );
  const messagesRes = await fetch(
    `${apiBaseUrl}/conversations/${conversationId}/messages`,
    {
      headers: { Authorization: `Bearer ${token}` },
    },
  );
  assert.equal(messagesRes.status, 200);
  const messages = await messagesRes.json();
  const confirmationsRes = await fetch(
    `${apiBaseUrl}/conversations/${conversationId}/write-confirmations`,
    {
      headers: { Authorization: `Bearer ${token}` },
    },
  );
  assert.equal(confirmationsRes.status, 200);
  const confirmations = await confirmationsRes.json();
  return {
    runId: submitData.runId,
    status,
    messages,
    confirmations,
  };
}

test("W07 (G09B + G10A): 7 AI write tools stage explicit confirmations with zero pre-confirm mutation, enforce owner/TTL/hash/version guards, and refresh business endpoints", async () => {
  const systemPort = new HttpSystemPort({
    systemBaseUrl: "http://127.0.0.1:3000",
    token: internalToken,
  });
  const modelProvider = new FakeModelProvider();
  const gatewayConfig = loadConfig({
    GATEWAY_TOKEN: gatewayToken,
    PORT: "0",
  });
  const { server: gatewayServer } = createGatewayApp(gatewayConfig, {
    systemPort,
    modelProvider,
  });
  await new Promise((resolve) => gatewayServer.listen(0, "127.0.0.1", resolve));
  const gatewayPort = gatewayServer.address().port;
  process.env.AI_GATEWAY_URL = `http://127.0.0.1:${gatewayPort}`;

  const liveApp = await NestFactory.create(AppModule, { logger: false });
  await liveApp.init();
  await liveApp.listen(0, "127.0.0.1");
  const liveApiBaseUrl = `http://127.0.0.1:${liveApp.getHttpServer().address().port}`;
  systemPort.systemBaseUrl = liveApiBaseUrl;

  try {
    const sessions = liveApp.get(LocalSessionService);
    const tokenA = createPairedAccessToken(sessions, OWNER_A, DEVICE_A);
    const db = LocalDatabase.getInstance().db;

    const convRes = await fetch(`${liveApiBaseUrl}/conversations`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokenA}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({}),
    });
    assert.equal(convRes.status, 201);
    const conversation = await convRes.json();
    const convId = conversation.id;

    // 1. Ambiguous date/time clarification & Delete refusal (zero tool calls, zero confirmations)
    const clarifyTurn = await sendChatAndWait(
      liveApiBaseUrl,
      tokenA,
      convId,
      'ช่วยสร้างนัดประชุม "วางแผนไตรมาส" พรุ่งนี้ช่วงบ่าย',
    );
    assert.equal(clarifyTurn.status.state, "completed");
    assert.equal(clarifyTurn.confirmations.length, 0);
    assert.match(
      clarifyTurn.messages.at(-1).content,
      /กรุณาระบุวันที่และเวลาให้ชัดเจน/u,
    );

    const deleteTurn = await sendChatAndWait(
      liveApiBaseUrl,
      tokenA,
      convId,
      "ช่วยลบงานของฉันทั้งหมด",
    );
    assert.equal(deleteTurn.status.state, "completed");
    assert.equal(deleteTurn.confirmations.length, 0);
    assert.match(
      deleteTurn.messages.at(-1).content,
      /อ่านข้อมูลเท่านั้น|ยังเพิ่ม แก้ไข หรือลบรายการไม่ได้/u,
    );

    // 2. Tool 1: tasks.create (stage -> zero DB rows -> confirm -> 1 DB row + idempotent replay)
    const taskCreateTurn = await sendChatAndWait(
      liveApiBaseUrl,
      tokenA,
      convId,
      'ช่วยเพิ่มงาน "ส่งรายงานงบประมาณ" ความสำคัญสูง วันครบกำหนด 2026-10-20',
    );
    assert.equal(taskCreateTurn.status.state, "completed");
    assert.equal(taskCreateTurn.confirmations.length, 1);
    const taskCreateConf = taskCreateTurn.confirmations[0];
    assert.equal(taskCreateConf.toolName, "tasks.create");
    assert.equal(taskCreateConf.status, "pending");

    const tasksBeforeConfirm = db
      .prepare("SELECT COUNT(*) AS cnt FROM tasks WHERE user_id = ?")
      .get(OWNER_A);
    assert.equal(
      Number(tasksBeforeConfirm.cnt),
      0,
      "Zero task rows may be written before explicit Owner confirmation",
    );

    // Tampered hash must fail closed with 409 ACTION_HASH_MISMATCH
    const badHashRes = await fetch(
      `${liveApiBaseUrl}/conversations/${convId}/write-confirmations/${taskCreateConf.confirmationId}/confirm`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ actionHash: "0".repeat(64) }),
      },
    );
    assert.equal(badHashRes.status, 409);

    // Unpaired / invalid bearer token must fail closed with 401
    const unauthRes = await fetch(
      `${liveApiBaseUrl}/conversations/${convId}/write-confirmations/${taskCreateConf.confirmationId}/confirm`,
      {
        method: "POST",
        headers: {
          Authorization: "Bearer invalid-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ actionHash: taskCreateConf.actionHash }),
      },
    );
    assert.equal(unauthRes.status, 401);

    // Mismatched conversation ID must fail closed with 404
    const wrongConvRes = await fetch(
      `${liveApiBaseUrl}/conversations/${OTHER_CONVERSATION_ID}/write-confirmations/${taskCreateConf.confirmationId}/confirm`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ actionHash: taskCreateConf.actionHash }),
      },
    );
    assert.equal(wrongConvRes.status, 404);

    // Owner A confirms with valid actionHash
    const confirmTaskCreateRes = await fetch(
      `${liveApiBaseUrl}/conversations/${convId}/write-confirmations/${taskCreateConf.confirmationId}/confirm`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ actionHash: taskCreateConf.actionHash }),
      },
    );
    const confirmTaskCreateBody = await confirmTaskCreateRes.json();
    assert.ok(
      [200, 201].includes(confirmTaskCreateRes.status),
      `Expected 200/201, got ${confirmTaskCreateRes.status}: ${JSON.stringify(confirmTaskCreateBody)}`,
    );
    assert.equal(confirmTaskCreateBody.confirmation.status, "confirmed");
    assert.equal(confirmTaskCreateBody.replayed, false);
    const createdTaskId = confirmTaskCreateBody.result.entityId;
    assert.ok(createdTaskId);

    // Duplicate confirm callback is idempotent (replayed: true, still 1 row in DB)
    const replayConfirmRes = await fetch(
      `${liveApiBaseUrl}/conversations/${convId}/write-confirmations/${taskCreateConf.confirmationId}/confirm`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ actionHash: taskCreateConf.actionHash }),
      },
    );
    assert.equal(replayConfirmRes.status, 200);
    const replayConfirmBody = await replayConfirmRes.json();
    assert.equal(replayConfirmBody.replayed, true);
    const tasksAfterReplay = db
      .prepare("SELECT COUNT(*) AS cnt FROM tasks WHERE user_id = ?")
      .get(OWNER_A);
    assert.equal(Number(tasksAfterReplay.cnt), 1);

    // 3. Tool 2: tasks.update (matched by title -> stage -> confirm -> version 2)
    const taskUpdateTurn = await sendChatAndWait(
      liveApiBaseUrl,
      tokenA,
      convId,
      'ช่วยแก้ไขงาน "ส่งรายงานงบประมาณ" เปลี่ยนชื่อเป็น "ส่งรายงานงบประมาณ Q4"',
    );
    const taskUpdateConf = taskUpdateTurn.confirmations.find(
      (c) => c.toolName === "tasks.update" && c.status === "pending",
    );
    assert.ok(taskUpdateConf, "Expected pending tasks.update confirmation");
    const confirmTaskUpdateRes = await fetch(
      `${liveApiBaseUrl}/conversations/${convId}/write-confirmations/${taskUpdateConf.confirmationId}/confirm`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ actionHash: taskUpdateConf.actionHash }),
      },
    );
    assert.equal(confirmTaskUpdateRes.status, 200);
    const confirmTaskUpdateBody = await confirmTaskUpdateRes.json();
    assert.equal(
      confirmTaskUpdateBody.result.entity.title,
      "ส่งรายงานงบประมาณ Q4",
    );
    assert.equal(confirmTaskUpdateBody.result.entity.version, 2);

    // 4. Tool 3: tasks.complete (matched by title -> stage -> confirm -> status = done, version 3)
    const taskCompleteTurn = await sendChatAndWait(
      liveApiBaseUrl,
      tokenA,
      convId,
      'ช่วยทำเครื่องหมายงาน "ส่งรายงานงบประมาณ Q4" ว่าเสร็จแล้ว',
    );
    const taskCompleteConf = taskCompleteTurn.confirmations.find(
      (c) => c.toolName === "tasks.complete" && c.status === "pending",
    );
    assert.ok(taskCompleteConf, "Expected pending tasks.complete confirmation");
    const confirmTaskCompleteRes = await fetch(
      `${liveApiBaseUrl}/conversations/${convId}/write-confirmations/${taskCompleteConf.confirmationId}/confirm`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ actionHash: taskCompleteConf.actionHash }),
      },
    );
    assert.equal(confirmTaskCompleteRes.status, 200);
    const confirmTaskCompleteBody = await confirmTaskCompleteRes.json();
    assert.equal(confirmTaskCompleteBody.result.entity.status, "done");
    assert.equal(confirmTaskCompleteBody.result.entity.version, 3);

    // 5. Tool 4: events.create (stage -> zero DB rows -> confirm -> 1 DB row)
    const eventCreateTurn = await sendChatAndWait(
      liveApiBaseUrl,
      tokenA,
      convId,
      'ช่วยสร้างนัดหมาย "ประชุมทีมวิศวกรรม" วันที่ 2026-10-21 10:00 ถึง 11:00 สถานที่คือ ห้องประชุม A',
    );
    const eventCreateConf = eventCreateTurn.confirmations.find(
      (c) => c.toolName === "events.create" && c.status === "pending",
    );
    assert.ok(eventCreateConf, "Expected pending events.create confirmation");
    const eventsBeforeConfirm = db
      .prepare("SELECT COUNT(*) AS cnt FROM events WHERE user_id = ?")
      .get(OWNER_A);
    assert.equal(Number(eventsBeforeConfirm.cnt), 0);

    const confirmEventCreateRes = await fetch(
      `${liveApiBaseUrl}/conversations/${convId}/write-confirmations/${eventCreateConf.confirmationId}/confirm`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ actionHash: eventCreateConf.actionHash }),
      },
    );
    assert.equal(confirmEventCreateRes.status, 200);
    const confirmEventCreateBody = await confirmEventCreateRes.json();
    assert.equal(
      confirmEventCreateBody.result.entity.title,
      "ประชุมทีมวิศวกรรม",
    );

    // 6. Tool 5: events.update (matched by title -> stage -> confirm -> version 2)
    const eventUpdateTurn = await sendChatAndWait(
      liveApiBaseUrl,
      tokenA,
      convId,
      'ช่วยแก้ไขนัดหมาย "ประชุมทีมวิศวกรรม" ย้ายไปที่ ห้องประชุมใหญ่ ชั้น 5',
    );
    const eventUpdateConf = eventUpdateTurn.confirmations.find(
      (c) => c.toolName === "events.update" && c.status === "pending",
    );
    assert.ok(eventUpdateConf, "Expected pending events.update confirmation");
    const confirmEventUpdateRes = await fetch(
      `${liveApiBaseUrl}/conversations/${convId}/write-confirmations/${eventUpdateConf.confirmationId}/confirm`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ actionHash: eventUpdateConf.actionHash }),
      },
    );
    assert.equal(confirmEventUpdateRes.status, 200);
    const confirmEventUpdateBody = await confirmEventUpdateRes.json();
    assert.equal(
      confirmEventUpdateBody.result.entity.location,
      "ห้องประชุมใหญ่ ชั้น 5",
    );
    assert.equal(confirmEventUpdateBody.result.entity.version, 2);

    // 7. Tool 6: notes.create (stage -> zero DB rows -> confirm -> 1 DB row)
    const noteCreateTurn = await sendChatAndWait(
      liveApiBaseUrl,
      tokenA,
      convId,
      'ช่วยจดโน้ต "สรุปแผนงาน" "เตรียมส่งมอบระบบครบทุกโมดูล"',
    );
    const noteCreateConf = noteCreateTurn.confirmations.find(
      (c) => c.toolName === "notes.create" && c.status === "pending",
    );
    assert.ok(noteCreateConf, "Expected pending notes.create confirmation");
    const notesBeforeConfirm = db
      .prepare("SELECT COUNT(*) AS cnt FROM notes WHERE user_id = ?")
      .get(OWNER_A);
    assert.equal(Number(notesBeforeConfirm.cnt), 0);

    const confirmNoteCreateRes = await fetch(
      `${liveApiBaseUrl}/conversations/${convId}/write-confirmations/${noteCreateConf.confirmationId}/confirm`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ actionHash: noteCreateConf.actionHash }),
      },
    );
    assert.equal(confirmNoteCreateRes.status, 200);
    const confirmNoteCreateBody = await confirmNoteCreateRes.json();
    assert.equal(confirmNoteCreateBody.result.entity.title, "สรุปแผนงาน");

    // 8. Tool 7: notes.update (matched by title -> stage -> confirm -> version 2)
    const noteUpdateTurn = await sendChatAndWait(
      liveApiBaseUrl,
      tokenA,
      convId,
      'ช่วยแก้ไขโน้ต "สรุปแผนงาน" เนื้อหาเป็น "ส่งมอบระบบและหลักฐานครบถ้วน"',
    );
    const noteUpdateConf = noteUpdateTurn.confirmations.find(
      (c) => c.toolName === "notes.update" && c.status === "pending",
    );
    assert.ok(noteUpdateConf, "Expected pending notes.update confirmation");
    const confirmNoteUpdateRes = await fetch(
      `${liveApiBaseUrl}/conversations/${convId}/write-confirmations/${noteUpdateConf.confirmationId}/confirm`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ actionHash: noteUpdateConf.actionHash }),
      },
    );
    assert.equal(confirmNoteUpdateRes.status, 200);
    const confirmNoteUpdateBody = await confirmNoteUpdateRes.json();
    assert.equal(
      confirmNoteUpdateBody.result.entity.content,
      "ส่งมอบระบบและหลักฐานครบถ้วน",
    );
    assert.equal(confirmNoteUpdateBody.result.entity.version, 2);

    // 9. Negative: Cancel proposal & Expired proposal & VERSION_CONFLICT
    const cancelTurn = await sendChatAndWait(
      liveApiBaseUrl,
      tokenA,
      convId,
      'ช่วยเพิ่มงาน "งานที่จะถูกยกเลิก"',
    );
    const cancelConf = cancelTurn.confirmations.find(
      (c) => c.status === "pending",
    );
    assert.ok(cancelConf);
    const cancelRes = await fetch(
      `${liveApiBaseUrl}/conversations/${convId}/write-confirmations/${cancelConf.confirmationId}/cancel`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({}),
      },
    );
    assert.equal(cancelRes.status, 200);
    const cancelBody = await cancelRes.json();
    assert.equal(cancelBody.confirmation.status, "cancelled");

    // Confirming after cancel must fail with 409
    const confirmAfterCancelRes = await fetch(
      `${liveApiBaseUrl}/conversations/${convId}/write-confirmations/${cancelConf.confirmationId}/confirm`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ actionHash: cancelConf.actionHash }),
      },
    );
    assert.equal(confirmAfterCancelRes.status, 409);

    // Expired confirmation (force expires_at in the past)
    const expireTurn = await sendChatAndWait(
      liveApiBaseUrl,
      tokenA,
      convId,
      'ช่วยเพิ่มงาน "งานที่หมดเวลา"',
    );
    const expireConf = expireTurn.confirmations.find(
      (c) => c.status === "pending",
    );
    assert.ok(expireConf);
    db.prepare(
      "UPDATE rev4_write_confirmations SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ?",
    ).run(expireConf.confirmationId);
    const confirmExpiredRes = await fetch(
      `${liveApiBaseUrl}/conversations/${convId}/write-confirmations/${expireConf.confirmationId}/confirm`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ actionHash: expireConf.actionHash }),
      },
    );
    assert.equal(confirmExpiredRes.status, 409);

    // VERSION_CONFLICT: stage an update on note "สรุปแผนงาน" (version 2), then bump note version to 3 before confirming
    const conflictTurn = await sendChatAndWait(
      liveApiBaseUrl,
      tokenA,
      convId,
      'ช่วยแก้ไขโน้ต "สรุปแผนงาน" เนื้อหาเป็น "แก้ไขที่ชนกัน"',
    );
    const conflictConf = conflictTurn.confirmations.find(
      (c) => c.status === "pending",
    );
    assert.ok(conflictConf);
    db.prepare("UPDATE notes SET version = version + 1 WHERE user_id = ?").run(
      OWNER_A,
    );
    const confirmConflictRes = await fetch(
      `${liveApiBaseUrl}/conversations/${convId}/write-confirmations/${conflictConf.confirmationId}/confirm`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ actionHash: conflictConf.actionHash }),
      },
    );
    assert.equal(confirmConflictRes.status, 409);

    // 10. Business UI HTTP Fallback verification (/system-data/v1/tasks, /events, /notes)
    const sysTasksRes = await fetch(`${liveApiBaseUrl}/system-data/v1/tasks`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(sysTasksRes.status, 200);
    const sysTasks = await sysTasksRes.json();
    assert.equal(sysTasks.items.length, 1);
    assert.equal(sysTasks.items[0].title, "ส่งรายงานงบประมาณ Q4");
    assert.equal(sysTasks.items[0].status, "done");

    const sysEventsRes = await fetch(
      `${liveApiBaseUrl}/system-data/v1/events?start_at=2026-10-01T00:00:00.000Z&end_at=2026-10-31T23:59:59.000Z`,
      {
        headers: { Authorization: `Bearer ${tokenA}` },
      },
    );
    assert.equal(sysEventsRes.status, 200);
    const sysEvents = await sysEventsRes.json();
    assert.equal(sysEvents.items.length, 1);
    assert.equal(sysEvents.items[0].location, "ห้องประชุมใหญ่ ชั้น 5");

    const sysNotesRes = await fetch(`${liveApiBaseUrl}/system-data/v1/notes`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(sysNotesRes.status, 200);
    const sysNotes = await sysNotesRes.json();
    assert.equal(sysNotes.items.length, 1);
    assert.equal(sysNotes.items[0].content, "ส่งมอบระบบและหลักฐานครบถ้วน");
  } finally {
    await liveApp.close();
    await new Promise((resolve) => gatewayServer.close(resolve));
  }
});
