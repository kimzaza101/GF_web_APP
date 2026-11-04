import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { extractAutomaticMemoryCandidate } from "@secretary/contracts";
import { insertTestSession, pgSkip, useTestOwners } from "./rev4-test-db.mjs";

const [ownerId, otherOwnerId] = useTestOwners(
  crypto.randomUUID(),
  crypto.randomUUID(),
);
const LEGACY_EMBEDDING_MODEL_KEY =
  "embeddinggemma:latest@abababababababababababababababababababababababababababababababab/eg-ollama-rqd-v1-d768";
const { signRev4RunGrant } =
  await import("../apps/api/dist/assistant-runtime/rev4-grant-signature.js");

test(
  "Rev4 vector Memory saves explicit requests active and enforces signed budget and owner scope",
  { skip: pgSkip },
  async () => {
    const names = [
      "LOCAL_MEMORY_ENABLED",
      "LOCAL_VECTOR_MEMORY_ENABLED",
      "LOCAL_MEMORY_EMBEDDING_MODEL_KEY",
      "LOCAL_MEMORY_AUTO_STORE_ENABLED",
      "LOCAL_OWNER_ID",
      "REV4_GRANT_KEY_ID",
      "REV4_GRANT_PRIVATE_KEY_PEM_B64",
      "REV4_GRANT_PUBLIC_KEY_PEM_B64",
    ];
    const previous = Object.fromEntries(
      names.map((name) => [name, process.env[name]]),
    );
    delete process.env.LOCAL_OWNER_ID;
    const grantKeys = crypto.generateKeyPairSync("ed25519");
    process.env.LOCAL_MEMORY_ENABLED = "true";
    process.env.LOCAL_VECTOR_MEMORY_ENABLED = "true";
    process.env.LOCAL_MEMORY_EMBEDDING_MODEL_KEY = LEGACY_EMBEDDING_MODEL_KEY;
    process.env.LOCAL_MEMORY_AUTO_STORE_ENABLED = "true";
    process.env.REV4_GRANT_KEY_ID = "vector-test-key";
    process.env.REV4_GRANT_PRIVATE_KEY_PEM_B64 = Buffer.from(
      grantKeys.privateKey.export({ type: "pkcs8", format: "pem" }),
    ).toString("base64");
    process.env.REV4_GRANT_PUBLIC_KEY_PEM_B64 = Buffer.from(
      grantKeys.publicKey.export({ type: "spki", format: "pem" }),
    ).toString("base64");

    const { AppModule } = await import("../apps/api/dist/app.module.js");
    const app = await NestFactory.create(AppModule, { logger: false });
    try {
      await app.init();
      const { Rev4SystemPortController } =
        await import("../apps/api/dist/assistant-runtime/rev4-system-port.controller.js");
      const { Rev4ConversationRepository } =
        await import("../apps/api/dist/assistant-runtime/rev4-conversation.repository.js");
      const { PersonalMemoryRepository } =
        await import("../apps/api/dist/local-data/personal-memory.repository.js");
      const { PersonalMemoryPreferencesRepository } =
        await import("../apps/api/dist/local-data/personal-memory-preferences.repository.js");
      const { PostgresDatabase } =
        await import("../apps/api/dist/local-data/postgres-database.js");
      const { Rev4RunsService } =
        await import("../apps/api/dist/assistant-runtime/rev4-runs.service.js");
      const controller = app.get(Rev4SystemPortController);
      const conversations = app.get(Rev4ConversationRepository);
      const memories = app.get(PersonalMemoryRepository);
      const memoryPreferences = app.get(PersonalMemoryPreferencesRepository);
      const db = PostgresDatabase.getInstance();
      assert.deepEqual(
        await memoryPreferences.get(ownerId),
        {
          search_enabled: false,
          automatic_capture_enabled: false,
          search_available: true,
          automatic_capture_available: true,
          updated_at: null,
        },
        "Memory consent starts off until the owner opts in",
      );
      // A Supabase session is one device: deviceId is the session ID.
      const deviceId = await insertTestSession(ownerId);
      const activeSessions = new Map();
      app.get(Rev4RunsService).getActiveSessionId = (runId) =>
        activeSessions.get(runId) ?? null;
      await memoryPreferences.update(ownerId, {
        search_enabled: true,
        automatic_capture_enabled: true,
      });

      const createRun = async (
        owner = ownerId,
        device = deviceId,
        text = "ช่วยจำว่าฉันชอบกาแฟดำ",
      ) => {
        const conversation = await conversations.createConversation(owner);
        const { run } = await conversations.createRun({
          ownerId: owner,
          deviceId: device,
          conversationId: conversation.id,
          idempotencyKey: crypto.randomUUID(),
          inputHash: crypto.randomBytes(32).toString("hex"),
          text,
        });
        if (owner === ownerId && device === deviceId) {
          activeSessions.set(run.id, deviceId);
        }
        return run;
      };
      const makeGrant = (run, capability, toolBudget = 1) => {
        const now = new Date();
        return signRev4RunGrant({
          contractVersion: "r4-ipc/0.2",
          issuer: "rev4-system",
          audience: "rev4-ai-core",
          runId: run.id,
          requestId: run.requestId,
          ownerId: run.ownerId,
          deviceId: run.deviceId,
          epoch: run.epoch,
          tools: [capability],
          serviceScopes: [capability],
          toolBudget,
          issuedAt: now.toISOString(),
          expiresAt: new Date(now.getTime() + 5 * 60 * 1000).toISOString(),
          jti: crypto.randomUUID(),
        });
      };

      const stageRun = await createRun();
      const stageGrant = makeGrant(stageRun, "memory.stage");
      const embedding = Array(768).fill(0);
      embedding[0] = 1;
      const stageRequest = {
        stepId: crypto.randomUUID(),
        candidate: {
          kind: "preference",
          key: null,
          value: "ชอบกาแฟดำ",
          source_conversation_id: stageRun.conversationId,
          source_message_id: stageRun.userMessageId,
          source_run_id: stageRun.id,
          valid_from: stageRun.createdAt,
        },
        embeddingModelKey: LEGACY_EMBEDDING_MODEL_KEY,
        embedding,
        grant: stageGrant,
      };
      const staged = await controller.stageMemory(stageRequest);
      const replayedStage = await controller.stageMemory(stageRequest);
      assert.deepEqual(replayedStage, staged);
      // Explicit chat requests are saved active (D18 lifted for owner Memory).
      assert.equal(staged.status, "active");
      const saved = await memories.get(ownerId, staged.candidateId);
      assert.equal(saved?.status, "active");
      assert.equal(saved?.source_created_at, stageRun.createdAt);
      assert.equal((await memories.listPending(ownerId)).length, 0);

      const sensitiveStageRun = await createRun();
      await assert.rejects(
        () =>
          controller.stageMemory({
            ...stageRequest,
            stepId: crypto.randomUUID(),
            candidate: {
              ...stageRequest.candidate,
              value: "รหัสผ่านอีเมลคือ hunter2",
              source_conversation_id: sensitiveStageRun.conversationId,
              source_message_id: sensitiveStageRun.userMessageId,
              source_run_id: sensitiveStageRun.id,
              valid_from: sensitiveStageRun.createdAt,
            },
            grant: makeGrant(sensitiveStageRun, "memory.stage"),
          }),
        (error) => error.getResponse?.().code === "MEMORY_SENSITIVE",
        "the System refuses to save sensitive data even with a valid grant",
      );

      const searchRun = await createRun();
      const searchGrant = makeGrant(searchRun, "memory.search");
      const searchRequest = {
        stepId: crypto.randomUUID(),
        queryVector: embedding,
        embeddingModelKey: LEGACY_EMBEDDING_MODEL_KEY,
        maxResults: 5,
        grant: searchGrant,
      };
      const found = await controller.searchContext(searchRequest);
      assert.equal(found.items.length, 1);
      assert.equal(found.items[0].id, staged.candidateId);
      assert.equal(found.items[0].owner_id, ownerId);

      await memoryPreferences.update(ownerId, { search_enabled: false });
      await assert.rejects(
        () => controller.searchContext(searchRequest),
        (error) => error.getResponse?.().code === "MEMORY_UNAVAILABLE",
        "revoking search consent must invalidate an already issued grant",
      );
      await memoryPreferences.update(ownerId, { search_enabled: true });

      const wrongOwnerRun = await createRun(otherOwnerId, crypto.randomUUID());
      await memoryPreferences.update(wrongOwnerRun.ownerId, {
        search_enabled: true,
      });
      await assert.rejects(
        () =>
          controller.searchContext({
            ...searchRequest,
            stepId: crypto.randomUUID(),
            grant: makeGrant(wrongOwnerRun, "memory.search"),
          }),
        (error) => error.getStatus?.() === 401,
        "a grant without a paired device session is rejected before owner data access",
      );

      await assert.rejects(
        () =>
          controller.searchContext({
            ...searchRequest,
            stepId: crypto.randomUUID(),
          }),
        (error) => error.getResponse?.().code === "TOOL_BUDGET_EXCEEDED",
      );
      assert.equal(await memories.delete(ownerId, staged.candidateId), true);
      assert.equal(
        (
          await db.get(
            "SELECT count(*) AS count FROM memory_embeddings WHERE item_id = ?",
            [staged.candidateId],
          )
        ).count,
        0,
        "deleting a Memory item must cascade to its stored vector",
      );

      const autoRun = await createRun(ownerId, deviceId, "ผมชอบกาแฟดำ");
      const autoGrant = makeGrant(autoRun, "memory.auto-store");
      const candidate = extractAutomaticMemoryCandidate({
        text: "ผมชอบกาแฟดำ",
        conversationId: autoRun.conversationId,
        messageId: autoRun.userMessageId,
        runId: autoRun.id,
        referenceNow: autoRun.createdAt,
      });
      assert.ok(candidate);
      candidate.expires_at = new Date(
        Date.now() + 5 * 24 * 60 * 60 * 1000,
      ).toISOString();
      const autoRequest = {
        stepId: deterministicAutoStoreStepId(autoGrant.requestId),
        candidate,
        embeddingModelKey: LEGACY_EMBEDDING_MODEL_KEY,
        embedding,
        grant: autoGrant,
      };
      const stored = await controller.autoStoreMemory(autoRequest);
      assert.equal(stored.action, "stored");
      assert.equal(stored.reason, "accepted");
      const active = await memories.get(ownerId, stored.memoryId);
      assert.equal(active?.status, "active");
      assert.equal(active?.confidence, 0.99);
      assert.equal(
        active?.expires_at,
        null,
        "preferences remain until deleted",
      );
      assert.equal(active?.source_message_id, autoRun.userMessageId);
      assert.deepEqual(await controller.autoStoreMemory(autoRequest), stored);

      const profileText = "ผมทำงานเป็นวิศวกร";
      const profileRun = await createRun(ownerId, deviceId, profileText);
      const profileGrant = makeGrant(profileRun, "memory.auto-store");
      const profileCandidate = {
        kind: "profile_fact",
        key: "profile.occupation",
        value: profileText,
        evidence: profileText,
        confidence: 0.99,
        source_conversation_id: profileRun.conversationId,
        source_message_id: profileRun.userMessageId,
        source_run_id: profileRun.id,
        valid_from: profileRun.createdAt,
      };
      await assert.rejects(
        controller.autoStoreMemory({
          stepId: deterministicAutoStoreStepId(profileGrant.requestId),
          candidate: profileCandidate,
          embeddingModelKey: LEGACY_EMBEDDING_MODEL_KEY,
          embedding,
          grant: profileGrant,
        }),
        /Invalid Rev4 automatic Memory request/,
        "the automatic Memory contract rejects profile facts before policy execution",
      );

      const projectText = "โปรเจกต์ของฉัน Alpha AI ใช้ Angular";
      const projectRun = await createRun(ownerId, deviceId, projectText);
      const projectGrant = makeGrant(projectRun, "memory.auto-store");
      const projectCandidate = {
        kind: "project",
        key: "project:alpha-ai",
        value: projectText,
        evidence: projectText,
        confidence: 0.99,
        source_conversation_id: projectRun.conversationId,
        source_message_id: projectRun.userMessageId,
        source_run_id: projectRun.id,
        valid_from: projectRun.createdAt,
        expires_at: new Date(
          Date.now() + 365 * 24 * 60 * 60 * 1000,
        ).toISOString(),
      };
      const projectStored = await controller.autoStoreMemory({
        stepId: deterministicAutoStoreStepId(projectGrant.requestId),
        candidate: projectCandidate,
        embeddingModelKey: LEGACY_EMBEDDING_MODEL_KEY,
        embedding,
        grant: projectGrant,
      });
      assert.equal(projectStored.action, "stored");
      assert.equal(
        (await memories.get(ownerId, projectStored.memoryId))?.key,
        "project:alpha-ai",
      );
      const projectMemory = await memories.get(ownerId, projectStored.memoryId);
      assert.ok(projectMemory?.expires_at);
      assert.ok(
        Date.parse(projectMemory.expires_at) <=
          Date.now() + 180 * 24 * 60 * 60 * 1000,
        "project facts cannot outlive the selected 180-day retention",
      );

      const paraphraseText = "ผมชอบกาแฟดำ";
      const paraphraseRun = await createRun(ownerId, deviceId, paraphraseText);
      const paraphraseGrant = makeGrant(paraphraseRun, "memory.auto-store");
      const paraphrase = await controller.autoStoreMemory({
        stepId: deterministicAutoStoreStepId(paraphraseGrant.requestId),
        candidate: {
          ...profileCandidate,
          kind: "preference",
          key: "preference:ชาเขียว",
          value: "ผมชอบชาเขียว",
          evidence: paraphraseText,
          source_conversation_id: paraphraseRun.conversationId,
          source_message_id: paraphraseRun.userMessageId,
          source_run_id: paraphraseRun.id,
          valid_from: paraphraseRun.createdAt,
        },
        embeddingModelKey: LEGACY_EMBEDDING_MODEL_KEY,
        embedding,
        grant: paraphraseGrant,
      });
      assert.equal(paraphrase.action, "ignored");
      assert.equal(paraphrase.reason, "unsupported_evidence");

      const revokedAutoRun = await createRun(ownerId, deviceId, "ผมชอบชาไทย");
      const revokedAutoGrant = makeGrant(revokedAutoRun, "memory.auto-store");
      const revokedAutoCandidate = extractAutomaticMemoryCandidate({
        text: "ผมชอบชาไทย",
        conversationId: revokedAutoRun.conversationId,
        messageId: revokedAutoRun.userMessageId,
        runId: revokedAutoRun.id,
        referenceNow: revokedAutoRun.createdAt,
      });
      await memoryPreferences.update(ownerId, {
        automatic_capture_enabled: false,
      });
      await assert.rejects(
        () =>
          controller.autoStoreMemory({
            stepId: deterministicAutoStoreStepId(revokedAutoGrant.requestId),
            candidate: revokedAutoCandidate,
            embeddingModelKey: LEGACY_EMBEDDING_MODEL_KEY,
            embedding,
            grant: revokedAutoGrant,
          }),
        (error) => error.getResponse?.().code === "MEMORY_UNAVAILABLE",
        "revoking capture consent must invalidate a newly issued stale-capability grant",
      );
      await memoryPreferences.update(ownerId, {
        automatic_capture_enabled: true,
      });

      const duplicateRun = await createRun(ownerId, deviceId, "ผมชอบกาแฟดำ");
      const duplicateGrant = makeGrant(duplicateRun, "memory.auto-store");
      const duplicateCandidate = extractAutomaticMemoryCandidate({
        text: "ผมชอบกาแฟดำ",
        conversationId: duplicateRun.conversationId,
        messageId: duplicateRun.userMessageId,
        runId: duplicateRun.id,
        referenceNow: duplicateRun.createdAt,
      });
      const duplicate = await controller.autoStoreMemory({
        stepId: deterministicAutoStoreStepId(duplicateGrant.requestId),
        candidate: duplicateCandidate,
        embeddingModelKey: LEGACY_EMBEDDING_MODEL_KEY,
        embedding,
        grant: duplicateGrant,
      });
      assert.equal(duplicate.action, "ignored");
      assert.equal(duplicate.reason, "duplicate");
      assert.equal(duplicate.memoryId, stored.memoryId);

      await new Promise((resolve) => setTimeout(resolve, 10));
      // Same thing, opposite preference: replaces the earlier fact.
      const updateRun = await createRun(ownerId, deviceId, "ผมไม่ชอบกาแฟดำ");
      const updateGrant = makeGrant(updateRun, "memory.auto-store");
      const updateCandidate = extractAutomaticMemoryCandidate({
        text: "ผมไม่ชอบกาแฟดำ",
        conversationId: updateRun.conversationId,
        messageId: updateRun.userMessageId,
        runId: updateRun.id,
        referenceNow: updateRun.createdAt,
      });
      const updated = await controller.autoStoreMemory({
        stepId: deterministicAutoStoreStepId(updateGrant.requestId),
        candidate: updateCandidate,
        embeddingModelKey: LEGACY_EMBEDDING_MODEL_KEY,
        embedding,
        grant: updateGrant,
      });
      assert.equal(updated.action, "updated");
      assert.equal(
        (await memories.get(ownerId, stored.memoryId))?.status,
        "superseded",
      );
      assert.equal(
        (await memories.get(ownerId, updated.memoryId))?.status,
        "active",
      );

      const sensitiveRun = await createRun(
        ownerId,
        deviceId,
        "ผมชอบใช้เมล kim@example.com",
      );
      const sensitiveGrant = makeGrant(sensitiveRun, "memory.auto-store");
      const sensitiveCandidate = extractAutomaticMemoryCandidate({
        text: "ผมชอบใช้เมล kim@example.com",
        conversationId: sensitiveRun.conversationId,
        messageId: sensitiveRun.userMessageId,
        runId: sensitiveRun.id,
        referenceNow: sensitiveRun.createdAt,
      });
      assert.ok(sensitiveCandidate);
      const sensitive = await controller.autoStoreMemory({
        stepId: deterministicAutoStoreStepId(sensitiveGrant.requestId),
        candidate: sensitiveCandidate,
        embeddingModelKey: LEGACY_EMBEDDING_MODEL_KEY,
        embedding,
        grant: sensitiveGrant,
      });
      assert.equal(sensitive.action, "ignored");
      assert.equal(sensitive.reason, "sensitive_data");
      assert.equal(sensitive.memoryId, null);

      const tamperedRun = await createRun(ownerId, deviceId, "ผมชอบกาแฟดำ");
      const tamperedGrant = makeGrant(tamperedRun, "memory.auto-store");
      const tamperedCandidate = extractAutomaticMemoryCandidate({
        text: "ผมชอบกาแฟดำ",
        conversationId: tamperedRun.conversationId,
        messageId: tamperedRun.userMessageId,
        runId: tamperedRun.id,
        referenceNow: tamperedRun.createdAt,
      });
      const tampered = await controller.autoStoreMemory({
        stepId: deterministicAutoStoreStepId(tamperedGrant.requestId),
        candidate: { ...tamperedCandidate, value: "hallucinated fact" },
        embeddingModelKey: LEGACY_EMBEDDING_MODEL_KEY,
        embedding,
        grant: tamperedGrant,
      });
      assert.equal(tampered.action, "ignored");
      assert.equal(tampered.reason, "unsupported_evidence");

      const expiredPreferenceSentinel = new Date(
        Date.now() + 5 * 24 * 60 * 60 * 1000,
      ).toISOString();
      await db.run("UPDATE memory_items SET expires_at = ? WHERE id = ?", [
        expiredPreferenceSentinel,
        stored.memoryId,
      ]);
      // Other test files share this database, so retention totals are lower bounds.
      const retention = await memories.enforceRetentionPolicy(
        new Date(Date.parse(projectMemory.expires_at) + 1),
      );
      assert.ok(retention.preferencesWithoutExpiry >= 1);
      assert.ok(retention.purgedProjectFacts >= 1);
      assert.equal(await memories.get(ownerId, projectStored.memoryId), null);
      assert.equal(
        (await memories.get(ownerId, stored.memoryId))?.expires_at,
        null,
      );
      assert.equal(
        (
          await db.get(
            "SELECT count(*) AS count FROM memory_embeddings WHERE item_id = ?",
            [projectStored.memoryId],
          )
        ).count,
        0,
        "project expiry must physically remove its vector too",
      );
    } finally {
      await app.close();
      for (const name of names) {
        if (previous[name] === undefined) delete process.env[name];
        else process.env[name] = previous[name];
      }
    }
  },
);

function deterministicAutoStoreStepId(requestId) {
  const bytes = crypto
    .createHash("sha256")
    .update(`gf-web-app/rev4/memory-auto-store/${requestId}`)
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
