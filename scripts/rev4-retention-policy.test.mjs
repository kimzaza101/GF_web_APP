import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { useIsolatedRev4Database } from "./rev4-test-db.mjs";

useIsolatedRev4Database("retention-policy");

test("Rev4 retention purges aged terminal artifacts and retains conversations and active runs", async () => {
  const { AppModule } = await import("../apps/api/dist/app.module.js");
  const app = await NestFactory.create(AppModule, { logger: false });
  try {
    await app.init();
    const { Rev4ConversationRepository } =
      await import("../apps/api/dist/assistant-runtime/rev4-conversation.repository.js");
    const { LocalDatabase } =
      await import("../apps/api/dist/local-data/database.js");
    const { LocalFileRepository } =
      await import("../apps/api/dist/local-data/local-file.repository.js");
    const { Rev4RetentionService } =
      await import("../apps/api/dist/assistant-runtime/rev4-retention.service.js");
    const conversations = app.get(Rev4ConversationRepository);
    const db = app.get(LocalDatabase).db;
    const files = app.get(LocalFileRepository);
    const ownerId = crypto.randomUUID();
    const deviceId = crypto.randomUUID();
    const now = new Date();
    const old = new Date(now.getTime() - 31 * 24 * 60 * 60 * 1000);
    const recent = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000);

    const createRun = (text) => {
      const conversation = conversations.createConversation(ownerId);
      const { run } = conversations.createRun({
        ownerId,
        deviceId,
        conversationId: conversation.id,
        idempotencyKey: crypto.randomUUID(),
        inputHash: crypto.randomBytes(32).toString("hex"),
        text,
      });
      return { conversation, run };
    };
    const finishRun = (run, timestamp) => {
      const append = (seq, type, data) =>
        conversations.appendEvent(run.id, {
          contractVersion: "r4-ipc/0.2",
          runId: run.id,
          epoch: run.epoch,
          seq,
          timestamp: timestamp.toISOString(),
          type,
          data,
        });
      append(1, "run.state", { state: "accepted" });
      append(2, "run.state", { state: "running" });
      append(3, "text.final", { text: "retained assistant reply" });
      append(4, "run.state", { state: "completed" });
    };
    const addReceipt = (jti, runId, createdAt) =>
      db
        .prepare(
          `INSERT INTO rev4_tool_receipts
            (jti, run_id, request_hash, receipt_json, created_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(
          jti,
          runId,
          crypto.randomBytes(32).toString("hex"),
          "{}",
          createdAt,
        );

    const expired = createRun("expired run");
    finishRun(expired.run, old);
    addReceipt(crypto.randomUUID(), expired.run.id, old.toISOString());

    const active = createRun("active run");
    for (const [seq, state] of ["accepted", "running"].entries()) {
      conversations.appendEvent(active.run.id, {
        contractVersion: "r4-ipc/0.2",
        runId: active.run.id,
        epoch: active.run.epoch,
        seq: seq + 1,
        timestamp: old.toISOString(),
        type: "run.state",
        data: { state },
      });
    }
    addReceipt(crypto.randomUUID(), active.run.id, old.toISOString());

    const recentRun = createRun("recent run");
    finishRun(recentRun.run, recent);
    addReceipt(crypto.randomUUID(), recentRun.run.id, recent.toISOString());
    addReceipt(crypto.randomUUID(), null, old.toISOString());

    const result = conversations.purgeExpiredRunArtifacts(now);
    assert.deepEqual(result, { runEvents: 4, toolReceipts: 2 });
    assert.equal(
      conversations.listEvents(ownerId, expired.run.id, 0).length,
      0,
    );
    assert.equal(
      conversations.getRun(ownerId, expired.run.id).state,
      "completed",
    );
    assert.equal(
      conversations.listMessages(ownerId, expired.conversation.id).length,
      2,
      "user and assistant conversation content must remain retained",
    );
    assert.equal(conversations.listEvents(ownerId, active.run.id, 0).length, 2);
    assert.equal(
      conversations.listEvents(ownerId, recentRun.run.id, 0).length,
      4,
    );
    assert.equal(
      db.prepare("SELECT count(*) AS count FROM rev4_tool_receipts").get()
        .count,
      2,
      "active and recent receipts remain after aged terminal receipts are purged",
    );

    const expiredUpload = files.beginUpload(ownerId, "staged.txt", 4);
    const stagedChunk = Buffer.from("data");
    files.putUploadChunk(
      ownerId,
      expiredUpload.upload_id,
      0,
      stagedChunk,
      crypto.createHash("sha256").update(stagedChunk).digest("hex"),
    );
    db.prepare(
      "UPDATE local_file_uploads SET expires_at = ? WHERE upload_id = ?",
    ).run(old.toISOString(), expiredUpload.upload_id);
    assert.equal(
      db.prepare("SELECT count(*) AS count FROM local_file_upload_chunks").get()
        .count,
      1,
    );

    const retention = app.get(Rev4RetentionService);
    const cleanup = retention.runCleanup(now);
    assert.equal(cleanup.fileUploads, 1);
    assert.equal(
      db.prepare("SELECT count(*) AS count FROM local_file_uploads").get()
        .count,
      0,
      "expired staging sessions are removed by System retention cleanup",
    );
    assert.equal(
      db.prepare("SELECT count(*) AS count FROM local_file_upload_chunks").get()
        .count,
      0,
      "expired staging cleanup cascades deletion of uploaded chunk bytes",
    );
  } finally {
    await app.close();
  }
});
