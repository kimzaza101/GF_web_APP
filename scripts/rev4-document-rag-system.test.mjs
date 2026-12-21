import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { useIsolatedRev4Database } from "./rev4-test-db.mjs";

useIsolatedRev4Database("document-rag");

test("System document search requires a signed owner-scoped grant and ledger step", async () => {
  const previous = {
    internalToken: process.env.SYSTEM_INTERNAL_TOKEN,
    grantKeyId: process.env.REV4_GRANT_KEY_ID,
    grantPrivate: process.env.REV4_GRANT_PRIVATE_KEY_PEM_B64,
    grantPublic: process.env.REV4_GRANT_PUBLIC_KEY_PEM_B64,
    fileStorage: process.env.LOCAL_FILE_STORAGE_ENABLED,
    documentRag: process.env.LOCAL_DOCUMENT_RAG_ENABLED,
  };
  const keyPair = crypto.generateKeyPairSync("ed25519");
  process.env.SYSTEM_INTERNAL_TOKEN = crypto
    .randomBytes(32)
    .toString("base64url");
  process.env.REV4_GRANT_KEY_ID = "document-rag-test-ed25519";
  process.env.REV4_GRANT_PRIVATE_KEY_PEM_B64 = Buffer.from(
    keyPair.privateKey.export({ type: "pkcs8", format: "pem" }),
  ).toString("base64");
  process.env.REV4_GRANT_PUBLIC_KEY_PEM_B64 = Buffer.from(
    keyPair.publicKey.export({ type: "spki", format: "pem" }),
  ).toString("base64");
  process.env.LOCAL_FILE_STORAGE_ENABLED = "true";
  process.env.LOCAL_DOCUMENT_RAG_ENABLED = "true";

  const { AppModule } = await import("../apps/api/dist/app.module.js");
  const { signRev4RunGrant } =
    await import("../apps/api/dist/assistant-runtime/rev4-grant-signature.js");
  const { LocalDocumentIndexer } =
    await import("../apps/api/dist/local-data/local-document-indexer.js");
  const { LocalFileRepository } =
    await import("../apps/api/dist/local-data/local-file.repository.js");
  const { LocalDatabase } =
    await import("../apps/api/dist/local-data/database.js");
  const { LocalSessionService } =
    await import("../apps/api/dist/local-auth/local-session.service.js");
  const { Rev4ConversationRepository } =
    await import("../apps/api/dist/assistant-runtime/rev4-conversation.repository.js");
  const { Rev4RunsService } =
    await import("../apps/api/dist/assistant-runtime/rev4-runs.service.js");
  const app = await NestFactory.create(AppModule, { logger: false });

  try {
    await app.init();
    await app.listen(0, "127.0.0.1");
    const address = app.getHttpServer().address();
    assert.ok(address && typeof address === "object");
    const endpoint = `http://127.0.0.1:${address.port}/internal/rev4/search-documents`;
    const ownerId = crypto.randomUUID();
    const deviceId = crypto.randomUUID();
    const sessions = app.get(LocalSessionService);
    assert.equal(sessions.bindOwner(ownerId), true);
    const pairingCode = sessions.createPairingCode(ownerId);
    const session = sessions.redeemPairingCode(
      pairingCode,
      deviceId,
      "document-rag-test",
      ownerId,
    );
    assert.ok(session);
    const conversations = app.get(Rev4ConversationRepository);
    const conversation = conversations.createConversation(ownerId);
    const run = conversations.createRun({
      ownerId,
      deviceId,
      conversationId: conversation.id,
      idempotencyKey: crypto.randomUUID(),
      inputHash: crypto.randomBytes(32).toString("hex"),
      text: "search a project file",
    }).run;
    const activeSessions = new Map([[run.id, session.sessionId]]);
    app.get(Rev4RunsService).getActiveSessionId = (runId) =>
      activeSessions.get(runId) ?? null;
    const files = app.get(LocalFileRepository);
    const indexer = app.get(LocalDocumentIndexer);
    const file = files.create(
      ownerId,
      "project-plan.md",
      Buffer.from(
        "The project uses owner scoped retrieval for long project files.",
      ),
    );
    assert.equal(
      (await indexer.index(ownerId, file.id))?.index_status,
      "indexed",
    );

    const issuedAt = new Date().toISOString();
    const grant = signRev4RunGrant({
      contractVersion: "r4-ipc/0.2",
      issuer: "rev4-system",
      audience: "rev4-ai-core",
      runId: run.id,
      requestId: run.requestId,
      ownerId,
      deviceId,
      epoch: run.epoch,
      tools: ["documents.search"],
      serviceScopes: ["documents.search"],
      toolBudget: 3,
      issuedAt,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      jti: crypto.randomUUID(),
    });
    const headers = {
      authorization: `Bearer ${process.env.SYSTEM_INTERNAL_TOKEN}`,
      "content-type": "application/json",
    };
    const stepId = crypto.randomUUID();
    const body = {
      stepId,
      query: "owner scoped retrieval",
      maxResults: 5,
      grant,
    };
    const response = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    assert.equal(response.status, 201);
    const receipt = await response.json();
    assert.equal(receipt.items.length, 1);
    assert.equal(receipt.items[0].fileId, file.id);
    assert.equal(receipt.items[0].fileName, "project-plan.md");
    assert.equal(receipt.items[0].chunkIndex, 1);

    const replay = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    assert.equal(replay.status, 201);
    assert.deepEqual(await replay.json(), receipt);

    const noMatch = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        ...body,
        stepId: crypto.randomUUID(),
        query: "unmatched phrase 918273",
      }),
    });
    assert.equal(noMatch.status, 201);
    assert.deepEqual((await noMatch.json()).items, []);

    assert.equal(files.delete(ownerId, file.id), true);
    assert.equal(await indexer.index(ownerId, file.id), null);
    const localDb = LocalDatabase.getInstance().db;
    assert.equal(
      localDb
        .prepare(
          "SELECT count(*) AS count FROM local_document_chunks WHERE file_id = ?",
        )
        .get(file.id).count,
      0,
      "deleting a source file must remove its persisted chunks",
    );
    assert.equal(
      localDb
        .prepare(
          "SELECT count(*) AS count FROM local_document_chunks_fts WHERE file_id = ?",
        )
        .get(file.id).count,
      0,
      "deleting a source file must remove its searchable FTS rows",
    );
    const deletedSourceSearch = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        ...body,
        stepId: crypto.randomUUID(),
      }),
    });
    assert.equal(deletedSourceSearch.status, 201);
    assert.deepEqual((await deletedSourceSearch.json()).items, []);

    const otherOwnerGrant = signRev4RunGrant({
      contractVersion: "r4-ipc/0.2",
      issuer: "rev4-system",
      audience: "rev4-ai-core",
      runId: crypto.randomUUID(),
      requestId: crypto.randomUUID(),
      ownerId: crypto.randomUUID(),
      deviceId: crypto.randomUUID(),
      epoch: 1,
      tools: ["documents.search"],
      serviceScopes: ["documents.search"],
      toolBudget: 1,
      issuedAt,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      jti: crypto.randomUUID(),
    });
    const otherOwnerResponse = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        ...body,
        stepId: crypto.randomUUID(),
        grant: otherOwnerGrant,
      }),
    });
    assert.equal(otherOwnerResponse.status, 401);

    const unsignedScopeGrant = signRev4RunGrant({
      contractVersion: "r4-ipc/0.2",
      issuer: "rev4-system",
      audience: "rev4-ai-core",
      runId: run.id,
      requestId: run.requestId,
      ownerId,
      deviceId,
      epoch: run.epoch,
      tools: [],
      serviceScopes: [],
      toolBudget: 1,
      issuedAt,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      jti: crypto.randomUUID(),
    });
    const denied = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        ...body,
        stepId: crypto.randomUUID(),
        grant: unsignedScopeGrant,
      }),
    });
    assert.equal(denied.status, 400);

    const budgetExceeded = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        ...body,
        stepId: crypto.randomUUID(),
        query: "long project",
      }),
    });
    assert.equal(budgetExceeded.status, 503);
    assert.equal((await budgetExceeded.json()).code, "TOOL_BUDGET_EXCEEDED");
  } finally {
    await app.close();
    for (const [name, value] of Object.entries({
      SYSTEM_INTERNAL_TOKEN: previous.internalToken,
      REV4_GRANT_KEY_ID: previous.grantKeyId,
      REV4_GRANT_PRIVATE_KEY_PEM_B64: previous.grantPrivate,
      REV4_GRANT_PUBLIC_KEY_PEM_B64: previous.grantPublic,
      LOCAL_FILE_STORAGE_ENABLED: previous.fileStorage,
      LOCAL_DOCUMENT_RAG_ENABLED: previous.documentRag,
    })) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});
