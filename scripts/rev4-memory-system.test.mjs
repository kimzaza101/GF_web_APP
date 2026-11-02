import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import {
  ownerHeaders,
  pgSkip,
  useOwnerAuth,
  useTestOwners,
} from "./rev4-test-db.mjs";

const [owner1, owner2] = useTestOwners(
  crypto.randomUUID(),
  crypto.randomUUID(),
);

test(
  "System Memory is opt-in, paired-session-only, reviewable, searchable, and deletable",
  { skip: pgSkip },
  async () => {
    useOwnerAuth(owner1);
    const previous = Object.fromEntries(
      [
        "LOCAL_MEMORY_ENABLED",
        "LOCAL_VECTOR_MEMORY_ENABLED",
        "LOCAL_MEMORY_EMBEDDING_MODEL_KEY",
        "LOCAL_MEMORY_AUTO_STORE_ENABLED",
      ].map((name) => [name, process.env[name]]),
    );
    process.env.LOCAL_MEMORY_ENABLED = "false";
    process.env.LOCAL_VECTOR_MEMORY_ENABLED = "false";
    delete process.env.LOCAL_MEMORY_EMBEDDING_MODEL_KEY;
    process.env.LOCAL_MEMORY_AUTO_STORE_ENABLED = "false";
    const { AppModule } = await import("../apps/api/dist/app.module.js");
    const app = await NestFactory.create(AppModule, { logger: false });
    try {
      await app.init();
      await app.listen(0, "127.0.0.1");
      const address = app.getHttpServer().address();
      assert.ok(address && typeof address === "object");
      const base = `http://127.0.0.1:${address.port}/system-data/v1/memory`;
      const { PostgresDatabase } =
        await import("../apps/api/dist/local-data/postgres-database.js");
      const { PersonalMemoryRepository } =
        await import("../apps/api/dist/local-data/personal-memory.repository.js");
      const { Rev4ConversationRepository } =
        await import("../apps/api/dist/assistant-runtime/rev4-conversation.repository.js");
      const headers1 = await ownerHeaders(owner1);
      // Only OWNER_USER_ID may use the System; any other account is rejected.
      const headers2 = await ownerHeaders(owner2);
      const db = PostgresDatabase.getInstance();
      const count = async (sql, params) =>
        Number((await db.get(sql, params)).count);
      const memories = app.get(PersonalMemoryRepository);
      const conversations = app.get(Rev4ConversationRepository);

      const memorySettingsUrl = `${base}/preferences`;
      const initialPreferencesResponse = await fetch(memorySettingsUrl, {
        headers: headers1,
      });
      assert.equal(initialPreferencesResponse.status, 200);
      assert.deepEqual(await initialPreferencesResponse.json(), {
        search_enabled: false,
        automatic_capture_enabled: false,
        search_available: false,
        automatic_capture_available: false,
        updated_at: null,
      });
      const unavailableOptIn = await fetch(memorySettingsUrl, {
        method: "PATCH",
        headers: headers1,
        body: JSON.stringify({ search_enabled: true }),
      });
      assert.equal(unavailableOptIn.status, 503);
      const invalidPreferences = await fetch(memorySettingsUrl, {
        method: "PATCH",
        headers: headers1,
        body: JSON.stringify({ search_enabled: true, owner_id: owner2 }),
      });
      assert.equal(invalidPreferences.status, 400);

      assert.equal((await fetch(`${base}/active`)).status, 401);
      assert.equal(
        (await fetch(`${base}/active`, { headers: headers1 })).status,
        503,
      );
      process.env.LOCAL_MEMORY_ENABLED = "true";
      process.env.LOCAL_VECTOR_MEMORY_ENABLED = "true";
      process.env.LOCAL_MEMORY_EMBEDDING_MODEL_KEY =
        "memory-preference-test-768";

      const searchOptInResponse = await fetch(memorySettingsUrl, {
        method: "PATCH",
        headers: headers1,
        body: JSON.stringify({ search_enabled: true }),
      });
      assert.equal(searchOptInResponse.status, 200);
      const searchPreferences = await searchOptInResponse.json();
      assert.equal(searchPreferences.search_enabled, true);
      assert.equal(searchPreferences.automatic_capture_enabled, false);
      assert.equal(searchPreferences.search_available, true);
      assert.equal(searchPreferences.automatic_capture_available, false);
      assert.ok(Date.parse(searchPreferences.updated_at));
      const owner2Preferences = await fetch(memorySettingsUrl, {
        headers: headers2,
      });
      assert.equal(owner2Preferences.status, 401);
      process.env.LOCAL_MEMORY_AUTO_STORE_ENABLED = "true";
      const captureOptInResponse = await fetch(memorySettingsUrl, {
        method: "PATCH",
        headers: headers1,
        body: JSON.stringify({ automatic_capture_enabled: true }),
      });
      assert.equal(captureOptInResponse.status, 200);
      const capturePreferences = await captureOptInResponse.json();
      assert.equal(capturePreferences.search_enabled, true);
      assert.equal(capturePreferences.automatic_capture_enabled, true);
      assert.equal(capturePreferences.automatic_capture_available, true);

      const strictBody = await fetch(`${base}/candidates`, {
        method: "POST",
        headers: headers1,
        body: JSON.stringify({
          kind: "preference",
          key: "สีของธีม",
          value: "ชอบธีมสีฟ้า",
          owner_id: owner2,
        }),
      });
      assert.equal(strictBody.status, 400);

      const forgedSource = await fetch(`${base}/candidates`, {
        method: "POST",
        headers: headers1,
        body: JSON.stringify({
          kind: "important_fact",
          value: "source ต้องเป็นของเจ้าของจริง",
          source_conversation_id: crypto.randomUUID(),
          source_message_id: crypto.randomUUID(),
          source_run_id: crypto.randomUUID(),
          source_created_at: new Date().toISOString(),
        }),
      });
      assert.equal(forgedSource.status, 404);

      const create = async (body) => {
        const response = await fetch(`${base}/candidates`, {
          method: "POST",
          headers: headers1,
          body: JSON.stringify(body),
        });
        assert.equal(response.status, 201);
        return response.json();
      };
      const review = (candidate, input, headers = headers1) =>
        fetch(`${base}/candidates/${candidate.id}/review`, {
          method: "POST",
          headers,
          body: JSON.stringify(input),
        });

      const first = await create({
        kind: "preference",
        key: "สีของธีม",
        value: "ชอบธีมสีฟ้า",
      });
      assert.equal(first.status, "pending");
      assert.equal(first.owner_id, owner1);
      assert.equal(
        (await fetch(`${base}/candidates`, { headers: headers2 })).status,
        401,
      );
      assert.equal(
        (
          await review(
            first,
            { action: "approve", expected_version: 1 },
            headers2,
          )
        ).status,
        401,
      );
      assert.equal(
        (
          await fetch(`${base}/candidates/${first.id}`, {
            method: "DELETE",
            headers: headers2,
          })
        ).status,
        404,
      );

      const approval = await review(first, {
        action: "approve",
        expected_version: 1,
      });
      assert.equal(approval.status, 201);
      const activeFirst = await approval.json();
      assert.equal(activeFirst.status, "active");
      assert.equal(activeFirst.version, 2);
      const search = await fetch(
        `${base}/active?query=${encodeURIComponent("ธีมสีฟ้า")}`,
        { headers: headers1 },
      );
      assert.equal(search.status, 200);
      assert.equal((await search.json())[0].id, first.id);

      const futureFrom = new Date(Date.now() + 1500).toISOString();
      const second = await create({
        kind: "preference",
        key: "สีของธีม",
        value: "เปลี่ยนเป็นธีมสีเขียว",
        valid_from: futureFrom,
      });
      const secondApproval = await review(second, {
        action: "approve",
        expected_version: 1,
      });
      assert.equal(secondApproval.status, 201);
      const beforeTransition = await fetch(`${base}/active?query=สีของธีม`, {
        headers: headers1,
      });
      const beforeItems = await beforeTransition.json();
      assert.deepEqual(
        beforeItems.map((item) => item.id),
        [first.id],
      );
      const afterTransition = await memories.listActive(owner1, {
        query: "สีของธีม",
        referenceNow: new Date(Date.parse(futureFrom) + 1000).toISOString(),
      });
      assert.deepEqual(
        afterTransition.map((item) => item.id),
        [second.id],
      );
      assert.equal(
        (await memories.listActive(owner2, { query: "สีของธีม" })).length,
        0,
      );

      const project = await create({
        kind: "project",
        key: "แผนอ่านหนังสือ",
        value: "อ่านวันละหนึ่งบท",
      });
      const editedResponse = await review(project, {
        action: "edit",
        expected_version: 1,
        kind: "project",
        key: "แผนอ่านหนังสือ",
        value: "อ่านวันละสองบท",
        valid_from: new Date().toISOString(),
        valid_until: null,
        expires_at: null,
      });
      assert.equal(editedResponse.status, 201);
      const edited = await editedResponse.json();
      assert.equal(edited.value, "อ่านวันละสองบท");
      assert.equal(edited.supersedes_id, project.id);
      const groupCount = await count(
        "SELECT count(*) AS count FROM memory_items WHERE fact_group_id = (SELECT fact_group_id FROM memory_items WHERE id = ?)",
        [edited.id],
      );
      assert.equal(groupCount, 2);
      assert.equal(await memories.delete(owner1, edited.id), true);
      assert.equal(
        await count(
          "SELECT count(*) AS count FROM memory_items WHERE id IN (?, ?)",
          [project.id, edited.id],
        ),
        0,
      );

      const declined = await create({
        kind: "temporary_state",
        value: "ข้อมูลที่ผู้ใช้ปฏิเสธต้องถูกลบทิ้ง",
      });
      const rejectResponse = await review(declined, {
        action: "reject",
        expected_version: 1,
      });
      assert.equal(rejectResponse.status, 201);
      assert.deepEqual(await rejectResponse.json(), {
        success: true,
        id: declined.id,
        action: "rejected",
      });
      assert.equal(await memories.get(owner1, declined.id), null);
      const auditColumns = (
        await db.all(
          `SELECT column_name AS name FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'memory_deletion_audit'
         ORDER BY ordinal_position`,
        )
      ).map((row) => row.name);
      assert.deepEqual(auditColumns, ["operation_id", "occurred_at"]);

      const stale = await review(first, {
        action: "approve",
        expected_version: 1,
      });
      assert.equal(stale.status, 404);

      const ownerHasNoSuperseded = await fetch(
        `${base}/active?query=สีของธีม`,
        {
          headers: headers2,
        },
      );
      assert.equal(ownerHasNoSuperseded.status, 401);

      const sourceConversation = await conversations.createConversation(owner1);
      const runId = crypto.randomUUID();
      const requestId = crypto.randomUUID();
      const sourceMessageId = crypto.randomUUID();
      const deviceId = crypto.randomUUID();
      const sourceAt = new Date().toISOString();
      const deadlineAt = new Date(Date.now() + 60_000).toISOString();
      await db.run(
        `INSERT INTO rev4_runs
        (id, request_id, conversation_id, owner_id, device_id, user_message_id,
         idempotency_key, input_hash, state, epoch, deadline_at, error_code,
         created_at, updated_at, terminal_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'completed', 1, ?, NULL, ?, ?, ?)`,
        [
          runId,
          requestId,
          sourceConversation.id,
          owner1,
          deviceId,
          sourceMessageId,
          `memory-source-${runId}`,
          "a".repeat(64),
          deadlineAt,
          sourceAt,
          sourceAt,
          sourceAt,
        ],
      );
      await db.run(
        `INSERT INTO rev4_messages
        (id, conversation_id, owner_id, run_id, role, content, created_at)
       VALUES (?, ?, ?, ?, 'user', ?, ?)`,
        [
          sourceMessageId,
          sourceConversation.id,
          owner1,
          runId,
          "synthetic source text",
          sourceAt,
        ],
      );
      const sourceMemory = await create({
        kind: "project",
        key: "source deletion fixture",
        value: "source-linked synthetic fact",
        source_conversation_id: sourceConversation.id,
        source_message_id: sourceMessageId,
        source_run_id: runId,
        source_created_at: sourceAt,
      });
      const sourceMemoryApproval = await review(sourceMemory, {
        action: "approve",
        expected_version: 1,
      });
      assert.equal(sourceMemoryApproval.status, 201);
      await db.run(
        `INSERT INTO rev4_tool_receipts(jti, run_id, request_hash, receipt_json, created_at)
       VALUES (?, ?, ?, ?, ?)`,
        [
          crypto.randomUUID(),
          runId,
          "b".repeat(64),
          JSON.stringify({ content: "synthetic receipt to purge" }),
          sourceAt,
        ],
      );
      const deletedConversation = await fetch(
        `${new URL(base).origin}/conversations/${sourceConversation.id}`,
        { method: "DELETE", headers: headers1 },
      );
      assert.equal(deletedConversation.status, 200);
      assert.deepEqual(await deletedConversation.json(), {
        success: true,
        id: sourceConversation.id,
        deletedMemories: 1,
      });
      for (const [table, column, id] of [
        ["rev4_conversations", "id", sourceConversation.id],
        ["rev4_runs", "id", runId],
        ["rev4_messages", "id", sourceMessageId],
        ["rev4_tool_receipts", "run_id", runId],
        ["memory_items", "source_conversation_id", sourceConversation.id],
        ["memory_items", "id", sourceMemory.id],
      ]) {
        assert.equal(
          await count(
            `SELECT count(*) AS count FROM ${table} WHERE ${column}::text = ?`,
            [id],
          ),
          0,
          `${table} should be purged`,
        );
      }

      const tombstonedConversation =
        await conversations.createConversation(owner1);
      const tombstonedRunId = crypto.randomUUID();
      const tombstonedMessageId = crypto.randomUUID();
      const tombstonedAt = new Date().toISOString();
      await db.run(
        `INSERT INTO rev4_runs
        (id, request_id, conversation_id, owner_id, device_id, user_message_id,
         idempotency_key, input_hash, state, epoch, deadline_at, error_code,
         created_at, updated_at, terminal_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'completed', 1, ?, NULL, ?, ?, ?)`,
        [
          tombstonedRunId,
          crypto.randomUUID(),
          tombstonedConversation.id,
          owner1,
          crypto.randomUUID(),
          tombstonedMessageId,
          `memory-tombstone-${tombstonedRunId}`,
          "c".repeat(64),
          new Date(Date.now() + 60_000).toISOString(),
          tombstonedAt,
          tombstonedAt,
          tombstonedAt,
        ],
      );
      await db.run(
        `INSERT INTO rev4_messages
        (id, conversation_id, owner_id, run_id, role, content, created_at)
       VALUES (?, ?, ?, ?, 'user', ?, ?)`,
        [
          tombstonedMessageId,
          tombstonedConversation.id,
          owner1,
          tombstonedRunId,
          "synthetic message in a tombstoned conversation",
          tombstonedAt,
        ],
      );
      await conversations.beginDeleteConversation(
        owner1,
        tombstonedConversation.id,
      );
      const lateCandidate = await fetch(`${base}/candidates`, {
        method: "POST",
        headers: headers1,
        body: JSON.stringify({
          kind: "project",
          key: "late source",
          value: "must not outlive a deleted source conversation",
          source_conversation_id: tombstonedConversation.id,
          source_message_id: tombstonedMessageId,
          source_run_id: tombstonedRunId,
          source_created_at: tombstonedAt,
        }),
      });
      assert.equal(lateCandidate.status, 404);
      await conversations.purgeDeletedConversation(
        owner1,
        tombstonedConversation.id,
      );
    } finally {
      await app.close();
      for (const [name, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  },
);
