import assert from "node:assert/strict";
import crypto from "node:crypto";
import { getEventListeners } from "node:events";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import test from "node:test";

const testDbDirectory = path.resolve(process.cwd(), ".cache", "test-dbs");
fs.mkdirSync(testDbDirectory, { recursive: true });

const ownerId = "10000000-0000-4000-8000-000000000001";
const deviceId = "30000000-0000-4000-8000-000000000001";
const deviceId2 = "30000000-0000-4000-8000-000000000002";

process.env.LOCAL_OWNER_ID = ownerId;
process.env.LOCAL_MEMORY_ENABLED = "false";
process.env.LOCAL_VECTOR_MEMORY_ENABLED = "false";
process.env.LOCAL_AUDIO_ENABLED = "false";
process.env.LOCAL_DOCUMENT_RAG_ENABLED = "false";
process.env.AI_GATEWAY_TOKEN = crypto.randomBytes(32).toString("base64url");

const grantKeys = crypto.generateKeyPairSync("ed25519");
process.env.REV4_GRANT_KEY_ID = "w01-session-regression-fixture";
process.env.REV4_GRANT_PRIVATE_KEY_PEM_B64 = Buffer.from(
  grantKeys.privateKey.export({ type: "pkcs8", format: "pem" }),
).toString("base64");
process.env.REV4_GRANT_PUBLIC_KEY_PEM_B64 = Buffer.from(
  grantKeys.publicKey.export({ type: "spki", format: "pem" }),
).toString("base64");
delete process.env.REV4_GRANT_PUBLIC_KEYRING_JSON;

const { LocalDatabase } =
  await import("../apps/api/dist/local-data/database.js");
const { LocalSessionService } =
  await import("../apps/api/dist/local-auth/local-session.service.js");
const { LocalSessionController } =
  await import("../apps/api/dist/local-auth/local-session.controller.js");
const { Rev4ConversationRepository } =
  await import("../apps/api/dist/assistant-runtime/rev4-conversation.repository.js");
const { Rev4ConversationService } =
  await import("../apps/api/dist/assistant-runtime/rev4-conversation.service.js");
const { Rev4RunsService } =
  await import("../apps/api/dist/assistant-runtime/rev4-runs.service.js");

function createTestDb(prefix = "w01-reg") {
  const dbPath = path.resolve(
    testDbDirectory,
    `${prefix}-${crypto.randomUUID()}.db`,
  );
  return new LocalDatabase(dbPath);
}

test("revoke before deferred execution: token invalidated, run cancelled, 0 Gateway dispatches", async () => {
  const database = createTestDb("w01-revoke-queued");
  let dispatches = 0;
  let resolveDispatch;
  const dispatchObserved = new Promise((resolve) => {
    resolveDispatch = resolve;
  });

  const gateway = http.createServer((request, response) => {
    if (request.method === "POST" && request.url === "/internal/rev4/runs") {
      dispatches += 1;
      response.writeHead(503, { "content-type": "application/json" });
      response.end(JSON.stringify({ fixture: "no model execution" }));
      resolveDispatch();
    } else {
      response.writeHead(404);
      response.end();
    }
  });

  await new Promise((resolve) => gateway.listen(0, "127.0.0.1", resolve));
  process.env.AI_GATEWAY_URL = `http://127.0.0.1:${gateway.address().port}`;

  try {
    const sessions = new LocalSessionService(database);
    const code = sessions.createPairingCode(ownerId);
    const session = sessions.redeemPairingCode(
      code,
      deviceId,
      "fixture-peer",
      ownerId,
    );
    assert.ok(session);
    const principal = sessions.validateAccessToken(session.accessToken);
    assert.ok(principal);

    const repository = new Rev4ConversationRepository(database);
    const coreRuns = new Rev4RunsService();
    const conversations = new Rev4ConversationService(
      repository,
      coreRuns,
      undefined,
      sessions,
    );
    const controller = new LocalSessionController(sessions, conversations);

    const conversation = conversations.createConversation(ownerId);
    const submitted = conversations.submitMessage(
      principal,
      conversation.id,
      "idem-revoke-before-dispatch",
      "testing queued run revocation",
    );
    assert.equal(repository.getRun(ownerId, submitted.runId).state, "accepted");
    assert.equal(coreRuns.getActiveRunsForSession(session.sessionId).length, 0);

    const revoked = await controller.revoke({
      headers: { authorization: `Bearer ${session.accessToken}` },
      rev4Principal: principal,
      rev4Authentication: "device-session",
    });
    assert.equal(revoked.revoked, true);
    assert.equal(sessions.validateAccessToken(session.accessToken), null);

    const stateImmediatelyAfterRevoke = repository.getRun(
      ownerId,
      submitted.runId,
    ).state;
    assert.equal(stateImmediatelyAfterRevoke, "cancelled");

    let timer;
    try {
      await Promise.race([
        dispatchObserved,
        new Promise((resolve) => {
          timer = setTimeout(resolve, 500);
        }),
      ]);
      await new Promise((resolve) => setTimeout(resolve, 30));
    } finally {
      clearTimeout(timer);
    }

    assert.equal(
      dispatches,
      0,
      "a revoked queued run must not dispatch to Core/Gateway",
    );
    assert.equal(
      repository.getRun(ownerId, submitted.runId).state,
      "cancelled",
    );
  } finally {
    gateway.closeAllConnections();
    await new Promise((resolve) => gateway.close(resolve));
    database.db.close();
  }
});

test("revoke after run starts: cancels active run and rejects post-revoke grant checks", async () => {
  const database = createTestDb("w01-revoke-active");
  let cancelRequests = 0;
  let runStartedResolve;
  const runStarted = new Promise((resolve) => {
    runStartedResolve = resolve;
  });

  let heldResponse;
  const gateway = http.createServer((request, response) => {
    if (request.method === "POST" && request.url === "/internal/rev4/runs") {
      heldResponse = response;
      runStartedResolve();
    } else if (
      request.method === "POST" &&
      request.url?.startsWith("/internal/rev4/runs/") &&
      request.url?.endsWith("/cancel")
    ) {
      cancelRequests += 1;
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ ok: true, cancelled: true }));
    } else {
      response.writeHead(404);
      response.end();
    }
  });

  await new Promise((resolve) => gateway.listen(0, "127.0.0.1", resolve));
  process.env.AI_GATEWAY_URL = `http://127.0.0.1:${gateway.address().port}`;

  try {
    const sessions = new LocalSessionService(database);
    const code = sessions.createPairingCode(ownerId);
    const session = sessions.redeemPairingCode(
      code,
      deviceId,
      "fixture-peer",
      ownerId,
    );
    assert.ok(session);
    const principal = sessions.validateAccessToken(session.accessToken);
    assert.ok(principal);

    const repository = new Rev4ConversationRepository(database);
    const coreRuns = new Rev4RunsService(
      undefined,
      undefined,
      undefined,
      sessions,
    );
    const conversations = new Rev4ConversationService(
      repository,
      coreRuns,
      undefined,
      sessions,
    );
    const controller = new LocalSessionController(sessions, conversations);

    const conversation = conversations.createConversation(ownerId);
    const submitted = conversations.submitMessage(
      principal,
      conversation.id,
      "idem-revoke-active-run",
      "testing active run revocation",
    );

    // Wait until run actually arrives at Gateway
    await runStarted;
    assert.equal(coreRuns.getActiveRunsForSession(session.sessionId).length, 1);

    // Revoke session while run is in progress
    const revoked = await controller.revoke({
      headers: { authorization: `Bearer ${session.accessToken}` },
      rev4Principal: principal,
      rev4Authentication: "device-session",
    });
    assert.equal(revoked.revoked, true);
    assert.equal(cancelRequests, 1, "Gateway should receive cancel request");

    // Session is no longer active
    assert.equal(
      sessions.isSessionActive(session.sessionId, ownerId, deviceId),
      false,
    );
    assert.equal(
      repository.isSessionActive(session.sessionId, ownerId, deviceId),
      false,
    );

    // Run in DB is cancelled
    assert.equal(
      repository.getRun(ownerId, submitted.runId).state,
      "cancelled",
    );
  } finally {
    if (heldResponse && !heldResponse.destroyed) {
      heldResponse.writeHead(503);
      heldResponse.end();
    }
    gateway.closeAllConnections();
    await new Promise((resolve) => gateway.close(resolve));
    database.db.close();
  }
});

test("consumed refresh-token replay before dispatch cancels queued run and prevents dispatch", async () => {
  const database = createTestDb("w01-refresh-replay");
  let dispatches = 0;

  const gateway = http.createServer((request, response) => {
    if (request.method === "POST" && request.url === "/internal/rev4/runs") {
      dispatches += 1;
      response.writeHead(503, { "content-type": "application/json" });
      response.end();
    } else {
      response.writeHead(404);
      response.end();
    }
  });

  await new Promise((resolve) => gateway.listen(0, "127.0.0.1", resolve));
  process.env.AI_GATEWAY_URL = `http://127.0.0.1:${gateway.address().port}`;

  try {
    const sessions = new LocalSessionService(database);
    const code = sessions.createPairingCode(ownerId);
    const initialSession = sessions.redeemPairingCode(
      code,
      deviceId,
      "fixture-peer",
      ownerId,
    );
    assert.ok(initialSession);

    // Rotate refresh token legitimately: initial refreshToken is now consumed
    const rotated = sessions.rotateRefreshToken(initialSession.refreshToken);
    assert.ok(rotated);
    const principal = sessions.validateAccessToken(rotated.accessToken);
    assert.ok(principal);

    const repository = new Rev4ConversationRepository(database);
    const coreRuns = new Rev4RunsService();
    const conversations = new Rev4ConversationService(
      repository,
      coreRuns,
      undefined,
      sessions,
    );
    const controller = new LocalSessionController(sessions, conversations);

    const conversation = conversations.createConversation(ownerId);
    const submitted = conversations.submitMessage(
      principal,
      conversation.id,
      "idem-refresh-replay-test",
      "testing replay cancellation",
    );
    assert.equal(repository.getRun(ownerId, submitted.runId).state, "accepted");

    // Replay the consumed refresh token before deferred dispatch occurs
    await assert.rejects(
      async () => {
        await controller.refresh({ refreshToken: initialSession.refreshToken });
      },
      { name: "UnauthorizedException" },
    );

    // Session is now revoked by replay detection
    assert.equal(sessions.validateAccessToken(rotated.accessToken), null);
    assert.equal(
      sessions.isSessionActive(rotated.sessionId, ownerId, deviceId),
      false,
    );

    // Queued run was cancelled by refresh replay handler
    assert.equal(
      repository.getRun(ownerId, submitted.runId).state,
      "cancelled",
    );

    // Wait past deferred window
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(
      dispatches,
      0,
      "No dispatch allowed after refresh replay revocation",
    );
    assert.equal(
      repository.getRun(ownerId, submitted.runId).state,
      "cancelled",
    );
  } finally {
    gateway.closeAllConnections();
    await new Promise((resolve) => gateway.close(resolve));
    database.db.close();
  }
});

test("session isolation: revoking one session does not cancel runs of another session", async () => {
  const database = createTestDb("w01-session-isolation");
  const dispatches = [];
  let resolveSession2Dispatch;
  const session2DispatchObserved = new Promise((resolve) => {
    resolveSession2Dispatch = resolve;
  });

  const gateway = http.createServer((request, response) => {
    if (request.method === "POST" && request.url === "/internal/rev4/runs") {
      let body = "";
      request.on("data", (chunk) => {
        body += chunk;
      });
      request.on("end", () => {
        const payload = JSON.parse(body);
        dispatches.push(payload.grant.runId);
        response.writeHead(503, { "content-type": "application/json" });
        response.end(JSON.stringify({ fixture: "handled" }));
        resolveSession2Dispatch();
      });
    } else {
      response.writeHead(404);
      response.end();
    }
  });

  await new Promise((resolve) => gateway.listen(0, "127.0.0.1", resolve));
  process.env.AI_GATEWAY_URL = `http://127.0.0.1:${gateway.address().port}`;

  try {
    const sessions = new LocalSessionService(database);
    const code1 = sessions.createPairingCode(ownerId);
    const session1 = sessions.redeemPairingCode(
      code1,
      deviceId,
      "peer-1",
      ownerId,
    );
    const principal1 = sessions.validateAccessToken(session1.accessToken);

    const code2 = sessions.createPairingCode(ownerId);
    const session2 = sessions.redeemPairingCode(
      code2,
      deviceId2,
      "peer-2",
      ownerId,
    );
    const principal2 = sessions.validateAccessToken(session2.accessToken);

    assert.notEqual(session1.sessionId, session2.sessionId);

    const repository = new Rev4ConversationRepository(database);
    const coreRuns = new Rev4RunsService();
    const conversations = new Rev4ConversationService(
      repository,
      coreRuns,
      undefined,
      sessions,
    );
    const controller = new LocalSessionController(sessions, conversations);

    const conv1 = conversations.createConversation(ownerId);
    const conv2 = conversations.createConversation(ownerId);

    const run1 = conversations.submitMessage(
      principal1,
      conv1.id,
      "idem-isolation-run-1",
      "session 1 message",
    );
    const run2 = conversations.submitMessage(
      principal2,
      conv2.id,
      "idem-isolation-run-2",
      "session 2 message",
    );

    // Revoke ONLY session 1
    const revoked1 = await controller.revoke({
      headers: { authorization: `Bearer ${session1.accessToken}` },
      rev4Principal: principal1,
      rev4Authentication: "device-session",
    });
    assert.equal(revoked1.revoked, true);

    // Session 1 is cancelled, Session 2 is still accepted
    assert.equal(repository.getRun(ownerId, run1.runId).state, "cancelled");
    assert.equal(repository.getRun(ownerId, run2.runId).state, "accepted");

    // Wait for session 2 dispatch
    await session2DispatchObserved;
    await new Promise((resolve) => setTimeout(resolve, 50));

    // Gateway only received dispatch for run2, never for run1
    assert.equal(
      dispatches.includes(run1.runId),
      false,
      "Run 1 must not dispatch",
    );
    assert.equal(dispatches.includes(run2.runId), true, "Run 2 must dispatch");
  } finally {
    gateway.closeAllConnections();
    await new Promise((resolve) => gateway.close(resolve));
    database.db.close();
  }
});

test("late callback or retry cannot revive a cancelled run", async () => {
  const database = createTestDb("w01-late-retry");
  let dispatches = 0;

  const gateway = http.createServer((request, response) => {
    if (request.method === "POST" && request.url === "/internal/rev4/runs") {
      dispatches += 1;
      response.writeHead(503, { "content-type": "application/json" });
      response.end();
    } else {
      response.writeHead(404);
      response.end();
    }
  });

  await new Promise((resolve) => gateway.listen(0, "127.0.0.1", resolve));
  process.env.AI_GATEWAY_URL = `http://127.0.0.1:${gateway.address().port}`;

  try {
    const sessions = new LocalSessionService(database);
    const code = sessions.createPairingCode(ownerId);
    const session = sessions.redeemPairingCode(
      code,
      deviceId,
      "fixture-peer",
      ownerId,
    );
    const principal = sessions.validateAccessToken(session.accessToken);

    const repository = new Rev4ConversationRepository(database);
    const coreRuns = new Rev4RunsService();
    const conversations = new Rev4ConversationService(
      repository,
      coreRuns,
      undefined,
      sessions,
    );
    const controller = new LocalSessionController(sessions, conversations);

    const conversation = conversations.createConversation(ownerId);
    const submitted = conversations.submitMessage(
      principal,
      conversation.id,
      "idem-late-callback",
      "test message",
    );

    // Revoke session before dispatch
    await controller.revoke({
      headers: { authorization: `Bearer ${session.accessToken}` },
      rev4Principal: principal,
      rev4Authentication: "device-session",
    });

    const state = repository.getRun(ownerId, submitted.runId).state;
    assert.equal(state, "cancelled");

    // Attempt late appendEvent on cancelled run
    const acceptedEventAppended = repository.appendEvent(submitted.runId, {
      contractVersion: "r4-ipc/0.2",
      runId: submitted.runId,
      epoch: 1,
      seq: 3,
      timestamp: new Date().toISOString(),
      type: "run.state",
      data: { state: "running" },
    });
    assert.equal(
      acceptedEventAppended,
      false,
      "appendEvent on cancelled run must be rejected",
    );
    assert.equal(
      repository.getRun(ownerId, submitted.runId).state,
      "cancelled",
      "state must not revive to running",
    );

    // Attempt retry via submitMessage with same idempotencyKey
    const retried = conversations.submitMessage(
      principal,
      conversation.id,
      "idem-late-callback",
      "test message",
    );
    assert.equal(retried.runId, submitted.runId);
    assert.equal(retried.state, "cancelled");
    assert.equal(retried.replayed, true);

    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(dispatches, 0, "No dispatch allowed for cancelled run retry");
  } finally {
    gateway.closeAllConnections();
    await new Promise((resolve) => gateway.close(resolve));
    database.db.close();
  }
});

test("rejecting revoked session cleans up active registries and abort listener without affecting other runs", async () => {
  const database = createTestDb("w01-cleanup-isolation");
  const dispatches = [];
  let heldResponse;
  let run1StartedResolve;
  const run1Started = new Promise((resolve) => {
    run1StartedResolve = resolve;
  });

  const gateway = http.createServer((request, response) => {
    if (request.method === "POST" && request.url === "/internal/rev4/runs") {
      let body = "";
      request.on("data", (chunk) => {
        body += chunk;
      });
      request.on("end", () => {
        const payload = JSON.parse(body);
        dispatches.push(payload.grant.runId);
        heldResponse = response;
        run1StartedResolve();
      });
    } else {
      response.writeHead(404);
      response.end();
    }
  });

  await new Promise((resolve) => gateway.listen(0, "127.0.0.1", resolve));
  process.env.AI_GATEWAY_URL = `http://127.0.0.1:${gateway.address().port}`;

  try {
    const sessions = new LocalSessionService(database);

    // Session 1: Active
    const code1 = sessions.createPairingCode(ownerId);
    const session1 = sessions.redeemPairingCode(
      code1,
      deviceId,
      "peer-cleanup-1",
      ownerId,
    );
    assert.ok(session1);
    assert.equal(
      sessions.isSessionActive(session1.sessionId, ownerId, deviceId),
      true,
    );

    // Session 2: Revoked
    const code2 = sessions.createPairingCode(ownerId);
    const session2 = sessions.redeemPairingCode(
      code2,
      deviceId2,
      "peer-cleanup-2",
      ownerId,
    );
    assert.ok(session2);
    assert.equal(sessions.revokeAccessToken(session2.accessToken), true);
    assert.equal(
      sessions.isSessionActive(session2.sessionId, ownerId, deviceId2),
      false,
    );

    const runs = new Rev4RunsService(undefined, undefined, undefined, sessions);

    // Run 1 (Active session)
    const run1Id = crypto.randomUUID();
    const externalSignal1 = new AbortController();
    assert.equal(getEventListeners(externalSignal1.signal, "abort").length, 0);

    const run1Promise = runs.executeRun(
      {
        conversationId: crypto.randomUUID(),
        input: { text: "run 1 active session" },
      },
      ownerId,
      deviceId,
      undefined,
      externalSignal1.signal,
      { runId: run1Id, sessionId: session1.sessionId },
    );

    // Wait until Run 1 reaches Gateway
    await run1Started;
    assert.equal(runs.getActiveRunsForSession(session1.sessionId).length, 1);
    assert.equal(runs.getActiveSessionId(run1Id), session1.sessionId);
    assert.equal(runs["activeAbortControllers"].has(run1Id), true);
    assert.equal(getEventListeners(externalSignal1.signal, "abort").length, 1);

    // Run 2 (Revoked session)
    const run2Id = crypto.randomUUID();
    const externalSignal2 = new AbortController();
    assert.equal(getEventListeners(externalSignal2.signal, "abort").length, 0);

    await assert.rejects(
      runs.executeRun(
        {
          conversationId: crypto.randomUUID(),
          input: { text: "run 2 revoked session" },
        },
        ownerId,
        deviceId2,
        undefined,
        externalSignal2.signal,
        { runId: run2Id, sessionId: session2.sessionId },
      ),
      /Session is not active or has been revoked/,
    );

    // Verify Run 2 is completely cleaned up
    assert.equal(
      runs.getActiveRunsForSession(session2.sessionId).length,
      0,
      "Run 2 must be removed from active runs for session",
    );
    assert.equal(
      runs.getActiveSessionId(run2Id),
      null,
      "Run 2 session ID must be null after rejection",
    );
    assert.equal(
      runs["activeAbortControllers"].has(run2Id),
      false,
      "Run 2 abort controller must be removed from activeAbortControllers",
    );
    assert.equal(
      getEventListeners(externalSignal2.signal, "abort").length,
      0,
      "Run 2 abort listener must be detached from externalSignal2",
    );

    // Verify Run 1 (Active run) was NOT affected by Run 2 rejection
    assert.equal(
      runs.getActiveRunsForSession(session1.sessionId).length,
      1,
      "Run 1 must remain active in session 1",
    );
    assert.equal(
      runs.getActiveSessionId(run1Id),
      session1.sessionId,
      "Run 1 session ID must remain bound",
    );
    assert.equal(
      runs["activeAbortControllers"].has(run1Id),
      true,
      "Run 1 abort controller must remain present",
    );
    assert.equal(
      getEventListeners(externalSignal1.signal, "abort").length,
      1,
      "Run 1 abort listener must remain attached",
    );

    // Terminate Run 1 via external signal and verify its cleanup
    externalSignal1.abort();
    await assert.rejects(run1Promise);

    assert.equal(runs.getActiveRunsForSession(session1.sessionId).length, 0);
    assert.equal(runs.getActiveSessionId(run1Id), null);
    assert.equal(runs["activeAbortControllers"].has(run1Id), false);
    assert.equal(getEventListeners(externalSignal1.signal, "abort").length, 0);

    // Verify Gateway was only called for Run 1, never for Run 2
    assert.deepEqual(dispatches, [run1Id]);
  } finally {
    if (heldResponse && !heldResponse.destroyed) {
      heldResponse.writeHead(503);
      heldResponse.end();
    }
    gateway.closeAllConnections();
    await new Promise((resolve) => gateway.close(resolve));
    database.db.close();
  }
});
