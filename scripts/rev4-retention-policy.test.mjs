import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { pgSkip, useTestOwners } from "./rev4-test-db.mjs";

const [ownerId] = useTestOwners();

test(
  "Rev4 retention purges aged terminal artifacts and retains conversations and active runs",
  { skip: pgSkip },
  async () => {
    const { AppModule } = await import("../apps/api/dist/app.module.js");
    const app = await NestFactory.create(AppModule, { logger: false });
    try {
      await app.init();
      const { Rev4ConversationRepository } =
        await import("../apps/api/dist/assistant-runtime/rev4-conversation.repository.js");
      const { PostgresDatabase } =
        await import("../apps/api/dist/local-data/postgres-database.js");
      const { LocalFileRepository } =
        await import("../apps/api/dist/local-data/local-file.repository.js");
      const { Rev4RetentionService } =
        await import("../apps/api/dist/assistant-runtime/rev4-retention.service.js");
      const conversations = app.get(Rev4ConversationRepository);
      const db = PostgresDatabase.getInstance();
      const files = app.get(LocalFileRepository);
      const deviceId = crypto.randomUUID();
      const now = new Date();
      const old = new Date(now.getTime() - 31 * 24 * 60 * 60 * 1000);
      const recent = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000);
      const count = async (sql, params) =>
        Number((await db.get(sql, params)).count);

      const createRun = async (text) => {
        const conversation = await conversations.createConversation(ownerId);
        const { run } = await conversations.createRun({
          ownerId,
          deviceId,
          conversationId: conversation.id,
          idempotencyKey: crypto.randomUUID(),
          inputHash: crypto.randomBytes(32).toString("hex"),
          text,
        });
        return { conversation, run };
      };
      const append = (run, seq, timestamp, type, data) =>
        conversations.appendEvent(run.id, {
          contractVersion: "r4-ipc/0.2",
          runId: run.id,
          epoch: run.epoch,
          seq,
          timestamp: timestamp.toISOString(),
          type,
          data,
        });
      const finishRun = async (run, timestamp) => {
        await append(run, 1, timestamp, "run.state", { state: "accepted" });
        await append(run, 2, timestamp, "run.state", { state: "running" });
        await append(run, 3, timestamp, "text.final", {
          text: "retained assistant reply",
        });
        await append(run, 4, timestamp, "run.state", { state: "completed" });
      };
      const receiptIds = [];
      const addReceipt = (runId, createdAt) => {
        const jti = crypto.randomUUID();
        receiptIds.push(jti);
        return db.run(
          `INSERT INTO rev4_tool_receipts
            (jti, run_id, request_hash, receipt_json, created_at)
           VALUES (?, ?, ?, ?, ?)`,
          [jti, runId, crypto.randomBytes(32).toString("hex"), "{}", createdAt],
        );
      };

      const expired = await createRun("expired run");
      await finishRun(expired.run, old);
      await addReceipt(expired.run.id, old.toISOString());

      const active = await createRun("active run");
      await append(active.run, 1, old, "run.state", { state: "accepted" });
      await append(active.run, 2, old, "run.state", { state: "running" });
      await addReceipt(active.run.id, old.toISOString());

      const recentRun = await createRun("recent run");
      await finishRun(recentRun.run, recent);
      await addReceipt(recentRun.run.id, recent.toISOString());
      await addReceipt(null, old.toISOString());

      // Other test files share this database, so purge totals are lower bounds.
      const result = await conversations.purgeExpiredRunArtifacts(now);
      assert.ok(result.runEvents >= 4, `runEvents ${result.runEvents}`);
      assert.ok(
        result.toolReceipts >= 2,
        `toolReceipts ${result.toolReceipts}`,
      );
      assert.equal(
        (await conversations.listEvents(ownerId, expired.run.id, 0)).length,
        0,
      );
      assert.equal(
        (await conversations.getRun(ownerId, expired.run.id)).state,
        "completed",
      );
      assert.equal(
        (await conversations.listMessages(ownerId, expired.conversation.id))
          .length,
        2,
        "user and assistant conversation content must remain retained",
      );
      assert.equal(
        (await conversations.listEvents(ownerId, active.run.id, 0)).length,
        2,
      );
      assert.equal(
        (await conversations.listEvents(ownerId, recentRun.run.id, 0)).length,
        4,
      );
      assert.equal(
        await count(
          "SELECT count(*) AS count FROM rev4_tool_receipts WHERE jti = ANY(?)",
          [receiptIds],
        ),
        2,
        "active and recent receipts remain after aged terminal receipts are purged",
      );

      const expiredUpload = await files.beginUpload(ownerId, "staged.txt", 4);
      const stagedChunk = Buffer.from("data");
      await files.putUploadChunk(
        ownerId,
        expiredUpload.upload_id,
        0,
        stagedChunk,
        crypto.createHash("sha256").update(stagedChunk).digest("hex"),
      );
      await db.run(
        "UPDATE local_file_uploads SET expires_at = ? WHERE upload_id = ?",
        [old.toISOString(), expiredUpload.upload_id],
      );
      const uploadRows = (table) =>
        count(`SELECT count(*) AS count FROM ${table} WHERE upload_id = ?`, [
          expiredUpload.upload_id,
        ]);
      assert.equal(await uploadRows("local_file_upload_chunks"), 1);

      const retention = app.get(Rev4RetentionService);
      const cleanup = await retention.runCleanup(now);
      assert.ok(cleanup.fileUploads >= 1);
      assert.equal(
        await uploadRows("local_file_uploads"),
        0,
        "expired staging sessions are removed by System retention cleanup",
      );
      assert.equal(
        await uploadRows("local_file_upload_chunks"),
        0,
        "expired staging cleanup cascades deletion of uploaded chunk bytes",
      );
    } finally {
      await app.close();
    }
  },
);

test(
  "POST /internal/maintenance is hidden without a token and needs the exact bearer token",
  { skip: pgSkip },
  async () => {
    const previous = process.env.MAINTENANCE_TOKEN;
    const { AppModule } = await import("../apps/api/dist/app.module.js");
    const app = await NestFactory.create(AppModule, { logger: false });
    try {
      await app.listen(0, "127.0.0.1");
      const url = `${await app.getUrl()}/internal/maintenance`;
      const post = (token) =>
        fetch(url, {
          method: "POST",
          headers: token ? { authorization: `Bearer ${token}` } : {},
        });
      delete process.env.MAINTENANCE_TOKEN;
      assert.equal((await post("x".repeat(40))).status, 404);
      process.env.MAINTENANCE_TOKEN = "m".repeat(40);
      assert.equal((await post()).status, 401);
      assert.equal((await post("m".repeat(39))).status, 401);
      const ok = await post("m".repeat(40));
      assert.equal(ok.status, 200);
      const body = await ok.json();
      assert.equal(typeof body.fileUploads, "number");
      assert.equal(typeof body.runArtifacts.runEvents, "number");
    } finally {
      if (previous === undefined) delete process.env.MAINTENANCE_TOKEN;
      else process.env.MAINTENANCE_TOKEN = previous;
      await app.close();
    }
  },
);
