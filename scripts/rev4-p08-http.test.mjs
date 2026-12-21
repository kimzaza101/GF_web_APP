import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { Rev4RunStatusSchema } from "@secretary/contracts";

process.env.NODE_ENV ??= "test";

const testDbDirectory = path.resolve(process.cwd(), ".cache", "test-dbs");
fs.mkdirSync(testDbDirectory, { recursive: true });
const testDbPath = path.join(
  testDbDirectory,
  `rev4-p08-http-${process.pid}-${crypto.randomUUID()}.db`,
);
const previous = {
  localDbPath: process.env.LOCAL_DB_PATH,
  gatewayUrl: process.env.AI_GATEWAY_URL,
  gatewayToken: process.env.AI_GATEWAY_TOKEN,
  supabaseUrl: process.env.SUPABASE_URL,
  supabaseKey: process.env.SUPABASE_PUBLISHABLE_KEY,
  systemToken: process.env.SYSTEM_INTERNAL_TOKEN,
  grantKeyId: process.env.REV4_GRANT_KEY_ID,
  grantPrivate: process.env.REV4_GRANT_PRIVATE_KEY_PEM_B64,
  grantPublic: process.env.REV4_GRANT_PUBLIC_KEY_PEM_B64,
  localAudioEnabled: process.env.LOCAL_AUDIO_ENABLED,
  localTtsBaseUrl: process.env.LOCAL_TTS_BASE_URL,
  localTtsAuthToken: process.env.LOCAL_TTS_AUTH_TOKEN,
  localMemoryEnabled: process.env.LOCAL_MEMORY_ENABLED,
  localVectorMemoryEnabled: process.env.LOCAL_VECTOR_MEMORY_ENABLED,
  localMemoryEmbeddingModelKey: process.env.LOCAL_MEMORY_EMBEDDING_MODEL_KEY,
  localMemoryAutoStoreEnabled: process.env.LOCAL_MEMORY_AUTO_STORE_ENABLED,
  readonlyPluginsEnabled: process.env.SYSTEM_READONLY_PLUGINS_ENABLED,
  connectorOwnerId: process.env.SYSTEM_CONNECTOR_OWNER_ID,
  systemDataBackend: process.env.SYSTEM_DATA_BACKEND,
  moodleBaseUrl: process.env.MOODLE_BASE_URL,
  moodleToken: process.env.MOODLE_WS_TOKEN,
};
process.env.LOCAL_DB_PATH = testDbPath;
process.env.LOCAL_MEMORY_ENABLED = "false";
process.env.SYSTEM_DATA_BACKEND = "local";
process.env.LOCAL_VECTOR_MEMORY_ENABLED = "false";
process.env.LOCAL_MEMORY_AUTO_STORE_ENABLED = "false";
delete process.env.LOCAL_MEMORY_EMBEDDING_MODEL_KEY;
process.env.SYSTEM_INTERNAL_TOKEN = crypto
  .randomBytes(32)
  .toString("base64url");
process.env.AI_GATEWAY_TOKEN = crypto.randomBytes(32).toString("base64url");

const gatewayRequests = [];
const connectorExecutionReceipts = [];
const connectorExecutionRequests = [];
const moodleRequests = [];
const ttsRequests = [];
const ttsAudioObjects = new Map();
let systemApiUrl;
let pairedSessionAccessToken;
const ttsAuthToken = "tts-test-token-not-for-production";
const ttsWav = Buffer.alloc(44);
ttsWav.write("RIFF", 0, "ascii");
ttsWav.writeUInt32LE(36, 4);
ttsWav.write("WAVE", 8, "ascii");
ttsWav.write("fmt ", 12, "ascii");
ttsWav.writeUInt32LE(16, 16);
ttsWav.writeUInt16LE(1, 20);
ttsWav.writeUInt16LE(1, 22);
ttsWav.writeUInt32LE(24000, 24);
ttsWav.writeUInt32LE(48000, 28);
ttsWav.writeUInt16LE(2, 32);
ttsWav.writeUInt16LE(16, 34);
ttsWav.write("data", 36, "ascii");
ttsWav.writeUInt32LE(0, 40);
const ttsServer = http.createServer(async (request, response) => {
  if (request.headers.authorization !== `Bearer ${ttsAuthToken}`) {
    response.writeHead(401, { "content-type": "application/json" });
    response.end(JSON.stringify({ message: "Unauthorized" }));
    return;
  }
  const match = /^\/v1\/audio\/([0-9a-f-]{36})\.wav$/i.exec(request.url || "");
  if (match && request.method === "DELETE") {
    ttsAudioObjects.delete(match[1]);
    response.writeHead(204);
    response.end();
    return;
  }
  if (match && request.method === "GET") {
    const bytes = ttsAudioObjects.get(match[1]);
    if (!bytes) {
      response.writeHead(404);
      response.end();
      return;
    }
    response.writeHead(200, {
      "content-type": "audio/wav",
      "content-length": bytes.length,
    });
    response.end(bytes);
    return;
  }
  if (request.method === "POST" && request.url === "/v1/tts") {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    ttsRequests.push(payload);
    const audioId = crypto.randomUUID();
    ttsAudioObjects.set(audioId, ttsWav);
    response.writeHead(200, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        engine: "f5_thai",
        fallback_used: false,
        format: "wav",
        sample_rate: 24000,
        duration_ms: 1,
        audio_url: `/v1/audio/${audioId}.wav`,
      }),
    );
    return;
  }
  response.writeHead(404);
  response.end();
});
const supabaseJwt = `${"a".repeat(20)}.${"b".repeat(20)}.${"c".repeat(20)}`;
const foreignSupabaseJwt = `${"d".repeat(20)}.${"e".repeat(20)}.${"f".repeat(20)}`;
const supabaseOwnerId = "10000000-0000-4000-8000-000000000004";
const foreignSupabaseOwnerId = "10000000-0000-4000-8000-000000000008";
const supabaseAuthServer = http.createServer((request, response) => {
  if (
    request.method !== "GET" ||
    request.url !== "/auth/v1/user" ||
    ![`Bearer ${supabaseJwt}`, `Bearer ${foreignSupabaseJwt}`].includes(
      request.headers.authorization,
    )
  ) {
    response.writeHead(401, { "content-type": "application/json" });
    response.end(JSON.stringify({ message: "Invalid access token." }));
    return;
  }
  response.writeHead(200, { "content-type": "application/json" });
  response.end(
    JSON.stringify({
      id:
        request.headers.authorization === `Bearer ${supabaseJwt}`
          ? supabaseOwnerId
          : foreignSupabaseOwnerId,
      aud: "authenticated",
      role: "authenticated",
      email: "test@example.invalid",
    }),
  );
});
let resolveCancelRunStarted;
const cancelRunStarted = new Promise((resolve) => {
  resolveCancelRunStarted = resolve;
});
let resolveRevocationRunStarted;
const revocationRunStarted = new Promise((resolve) => {
  resolveRevocationRunStarted = resolve;
});
let releaseRevocationRun;
let revocationRunId;
const gatewayCancelRequests = [];
const gateway = http.createServer(async (request, response) => {
  if (/^\/internal\/rev4\/runs\/[0-9a-f-]+\/cancel$/.test(request.url || "")) {
    const runId = request.url.split("/").at(-2);
    gatewayCancelRequests.push(runId);
    if (runId === revocationRunId) releaseRevocationRun?.();
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ cancelled: true }));
    return;
  }
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  assert.equal(request.url, "/internal/rev4/runs");
  assert.equal(
    request.headers.authorization,
    `Bearer ${process.env.AI_GATEWAY_TOKEN}`,
  );
  const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  gatewayRequests.push(body);
  const { runId, epoch } = body.coreInput;
  const isSlowCancelCase = body.coreInput.input.text === "cancel now";
  const isRevocationCase = body.coreInput.input.text === "pause for revoke";
  const isMoodleConnectorCase =
    body.coreInput.input.text === "Check my Moodle assignments";
  const publishesAudio = body.options?.enableAudio === true;
  if (isSlowCancelCase) resolveCancelRunStarted();
  let text = `ตอบกลับ ${gatewayRequests.length}`;
  let connectorProposal;
  let sequence = 1;
  const makeEvent = (type, data) => ({
    contractVersion: "r4-ipc/0.2",
    runId,
    epoch,
    seq: sequence++,
    timestamp: new Date().toISOString(),
    type,
    data,
  });
  const initialEvents = [
    makeEvent("run.state", { state: "accepted" }),
    makeEvent("run.state", { state: "running" }),
  ];
  response.writeHead(200, {
    "content-type": "application/x-ndjson; charset=utf-8",
  });
  response.write(
    initialEvents.map((event) => `${JSON.stringify(event)}\n`).join(""),
  );
  if (isRevocationCase) {
    revocationRunId = runId;
    resolveRevocationRunStarted(body);
    await new Promise((resolve) => {
      releaseRevocationRun = resolve;
    });
    if (response.destroyed) return;
  }
  if (isMoodleConnectorCase) {
    const definition = body.coreInput.allowedTools.find(
      (tool) => tool.publicName === "get_moodle_assignments",
    );
    assert.ok(definition, "System must expose the enabled Moodle read tool");
    assert.ok(body.grant.tools.includes("plugin.moodle.read"));
    assert.ok(body.grant.serviceScopes.includes("plugin.moodle.read"));
    connectorProposal = {
      runId,
      epoch,
      stepId: crypto.randomUUID(),
      executorKey: definition.executorKey,
      schemaVersion: definition.schemaVersion,
      arguments: {
        dueFrom: "2026-10-12T00:00:00.000Z",
        dueBefore: "2026-10-20T00:00:00.000Z",
        limit: 10,
      },
    };
    response.write(
      `${JSON.stringify(makeEvent("tool.proposal", connectorProposal))}\n`,
    );
    const connectorRequest = {
      proposal: connectorProposal,
      grant: body.grant,
    };
    connectorExecutionRequests.push(connectorRequest);
    const connectorResponse = await fetch(
      `${systemApiUrl}/internal/rev4/execute-tool`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${process.env.SYSTEM_INTERNAL_TOKEN}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(connectorRequest),
      },
    );
    assert.equal(connectorResponse.status, 201);
    const connectorReceipt = await connectorResponse.json();
    connectorExecutionReceipts.push(connectorReceipt);
    assert.equal(connectorReceipt.status, "succeeded");
    assert.equal(connectorReceipt.executorKey, "plugin.moodle.read");
    const activeConnectorReplay = await fetch(
      `${systemApiUrl}/internal/rev4/execute-tool`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${process.env.SYSTEM_INTERNAL_TOKEN}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(connectorRequest),
      },
    );
    assert.equal(activeConnectorReplay.status, 201);
    assert.deepEqual(await activeConnectorReplay.json(), connectorReceipt);
    text = `พบงาน Moodle ${connectorReceipt.data.assignments.length} รายการ`;
  }
  if (isSlowCancelCase) {
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }

  let audioData;
  let behaviorData;
  if (publishesAudio) {
    let runIsRunning = false;
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const statusResponse = await fetch(`${systemApiUrl}/runs/${runId}`, {
        headers: { authorization: `Bearer ${pairedSessionAccessToken}` },
      });
      if (
        statusResponse.ok &&
        (await statusResponse.json()).state === "running"
      ) {
        runIsRunning = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal(
      runIsRunning,
      true,
      "System must persist running before audio publish",
    );
    const chunkId = crypto.randomUUID();
    const audioPublish = await fetch(
      `${systemApiUrl}/internal/rev4/publish-audio`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${process.env.SYSTEM_INTERNAL_TOKEN}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          conversationId: body.coreInput.conversationId,
          messageId: body.coreInput.messageId,
          chunkId,
          chunkIndex: 0,
          mime: "audio/wav",
          sampleRate: 24000,
          durationMs: 500,
          audioBase64: ttsWav.toString("base64"),
          grant: body.grant,
        }),
      },
    );
    assert.equal(audioPublish.status, 201);
    const { audioObjectId } = await audioPublish.json();
    behaviorData = {
      intent: {
        state: "speaking",
        primaryEmotion: "neutral",
        emotionWeights: {
          neutral: 1,
          happy: 0,
          excited: 0,
          thinking: 0,
          worried: 0,
          annoyed: 0,
          shy: 0,
          sad: 0,
          sleepy: 0,
          surprised: 0,
        },
        intensity: 0.5,
        speaking: true,
        target: {},
        transitionMs: 100,
        priority: 1,
      },
      utteranceId: body.coreInput.messageId,
      chunkId,
      chunkIndex: 0,
    };
    audioData = {
      audioObjectId,
      utteranceId: body.coreInput.messageId,
      chunkId,
      chunkIndex: 0,
      mime: "audio/wav",
      sampleRate: 24000,
      durationMs: 500,
    };
  }
  const events = [
    makeEvent("text.delta", { text }),
    ...(behaviorData ? [makeEvent("behavior.intent", behaviorData)] : []),
    ...(audioData ? [makeEvent("audio.chunk", audioData)] : []),
    makeEvent("text.final", { text }),
    makeEvent("response.completed", { messageId: body.coreInput.messageId }),
    makeEvent("run.state", { state: "completed" }),
  ];
  response.end(events.map((event) => `${JSON.stringify(event)}\n`).join(""));
});

const listen = (server) =>
  new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve(server.address().port);
    });
  });
const close = (server) =>
  new Promise((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections?.();
  });

test("P08 System HTTP: paired sessions, persisted multi-turn chat, idempotent resume/cancel, and owner isolation", async () => {
  const gatewayPort = await listen(gateway);
  const ttsPort = await listen(ttsServer);
  const supabasePort = await listen(supabaseAuthServer);
  process.env.AI_GATEWAY_URL = `http://127.0.0.1:${gatewayPort}`;
  process.env.LOCAL_AUDIO_ENABLED = "false";
  process.env.LOCAL_TTS_BASE_URL = `http://127.0.0.1:${ttsPort}`;
  process.env.LOCAL_TTS_AUTH_TOKEN = ttsAuthToken;
  process.env.SUPABASE_URL = `http://127.0.0.1:${supabasePort}`;
  process.env.SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test_key";
  const ownerId = supabaseOwnerId;
  process.env.SYSTEM_READONLY_PLUGINS_ENABLED = "true";
  process.env.SYSTEM_CONNECTOR_OWNER_ID = ownerId;
  process.env.MOODLE_BASE_URL = "https://moodle.connector.test";
  process.env.MOODLE_WS_TOKEN = "moodle-test-token-not-for-production";
  const signingKeys = crypto.generateKeyPairSync("ed25519");
  process.env.REV4_GRANT_KEY_ID = "p08-test-key";
  process.env.REV4_GRANT_PRIVATE_KEY_PEM_B64 = Buffer.from(
    signingKeys.privateKey.export({ type: "pkcs8", format: "pem" }),
  ).toString("base64");
  process.env.REV4_GRANT_PUBLIC_KEY_PEM_B64 = Buffer.from(
    signingKeys.publicKey.export({ type: "spki", format: "pem" }),
  ).toString("base64");

  const { AppModule } = await import("../apps/api/dist/app.module.js");
  const { LocalSessionService } =
    await import("../apps/api/dist/local-auth/local-session.service.js");
  const { LocalDatabase } =
    await import("../apps/api/dist/local-data/database.js");
  const { bearerToken } =
    await import("../apps/api/dist/local-auth/local-session.guard.js");
  assert.equal(
    bearerToken({ headers: { authorization: `Bearer ${supabaseJwt}` } }),
    supabaseJwt,
  );
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url =
      typeof input === "string"
        ? new URL(input)
        : input instanceof URL
          ? input
          : new URL(input.url);
    if (
      url.hostname === "moodle.connector.test" &&
      url.pathname.endsWith("/webservice/rest/server.php")
    ) {
      const fields = new URLSearchParams(String(init.body ?? ""));
      moodleRequests.push({ url: url.href, method: init.method, fields });
      const dueAt = Date.parse("2026-10-13T12:00:00.000Z") / 1000;
      return new Response(
        JSON.stringify({
          courses: [
            {
              id: 55,
              fullname: "Systems Engineering",
              assignments: [
                { id: 88, name: "Architecture reflection", duedate: dueAt },
              ],
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return originalFetch(input, init);
  };
  const app = await NestFactory.create(AppModule, { logger: false });
  try {
    await app.init();
    await app.listen(0, "127.0.0.1");
    const apiAddress = app.getHttpServer().address();
    assert.ok(apiAddress && typeof apiAddress === "object");
    const api = `http://127.0.0.1:${apiAddress.port}`;
    systemApiUrl = api;
    const sessionService = app.get(LocalSessionService);
    const { Rev4ConversationRepository } =
      await import("../apps/api/dist/assistant-runtime/rev4-conversation.repository.js");
    const conversationRepository = app.get(Rev4ConversationRepository);
    const deviceId = "30000000-0000-4000-8000-000000000001";
    const anonymousPairingCode = await fetch(
      `${api}/device-sessions/pairing-code`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      },
    );
    assert.equal(anonymousPairingCode.status, 401);
    const supabaseHeaders = {
      authorization: `Bearer ${supabaseJwt}`,
      "content-type": "application/json",
    };
    const pairingCodeResponse = await fetch(
      `${api}/device-sessions/pairing-code`,
      { method: "POST", headers: supabaseHeaders, body: "{}" },
    );
    assert.equal(pairingCodeResponse.status, 201);
    const pairingCodePayload = await pairingCodeResponse.json();
    assert.match(pairingCodePayload.code, /^\d{6}$/u);
    assert.ok(Date.parse(pairingCodePayload.expiresAt) > Date.now());
    assert.equal(sessionService.getBoundOwnerId(), ownerId);

    const unpaired = await fetch(`${api}/conversations`);
    assert.equal(unpaired.status, 401);
    const unpairedSessions = await fetch(`${api}/device-sessions`);
    assert.equal(unpairedSessions.status, 401);

    const unauthorizedPairFields = await fetch(`${api}/device-sessions/pair`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        code: pairingCodePayload.code,
        deviceId,
        ownerId,
      }),
    });
    assert.equal(unauthorizedPairFields.status, 400);

    const pairResponse = await fetch(`${api}/device-sessions/pair`, {
      method: "POST",
      headers: supabaseHeaders,
      body: JSON.stringify({ code: pairingCodePayload.code, deviceId }),
    });
    assert.equal(pairResponse.status, 201);
    const session = await pairResponse.json();
    pairedSessionAccessToken = session.accessToken;
    assert.equal(session.ownerId, ownerId);
    assert.equal(session.deviceId, deviceId);

    const foreignOwnerSessions = await fetch(`${api}/device-sessions`, {
      headers: { authorization: `Bearer ${foreignSupabaseJwt}` },
    });
    assert.equal(foreignOwnerSessions.status, 401);

    const activeSessionsResponse = await fetch(`${api}/device-sessions`, {
      headers: { authorization: `Bearer ${session.accessToken}` },
    });
    assert.equal(activeSessionsResponse.status, 200);
    const activeSessions = await activeSessionsResponse.json();
    assert.equal(activeSessions.length, 1);
    assert.equal(activeSessions[0].sessionId, session.sessionId);
    assert.equal(activeSessions[0].deviceId, deviceId);
    assert.equal(activeSessions[0].current, true);
    assert.equal("accessToken" in activeSessions[0], false);
    assert.equal("refreshToken" in activeSessions[0], false);

    const secondDeviceId = "30000000-0000-4000-8000-000000000005";
    const secondDevicePairingCode = sessionService.createPairingCode(ownerId);
    const secondDevicePair = await fetch(`${api}/device-sessions/pair`, {
      method: "POST",
      headers: supabaseHeaders,
      body: JSON.stringify({
        code: secondDevicePairingCode,
        deviceId: secondDeviceId,
      }),
    });
    assert.equal(secondDevicePair.status, 201);
    const secondDeviceSession = await secondDevicePair.json();
    const twoSessionsResponse = await fetch(`${api}/device-sessions`, {
      headers: { authorization: `Bearer ${session.accessToken}` },
    });
    const twoSessions = await twoSessionsResponse.json();
    assert.equal(twoSessionsResponse.status, 200);
    assert.equal(twoSessions.length, 2);
    assert.equal(twoSessions.filter((item) => item.current).length, 1);

    const secondDeviceRevoked = await fetch(
      `${api}/device-sessions/${secondDeviceSession.sessionId}/revoke`,
      {
        method: "POST",
        headers: { authorization: `Bearer ${session.accessToken}` },
      },
    );
    assert.equal(secondDeviceRevoked.status, 201);
    assert.deepEqual(await secondDeviceRevoked.json(), { revoked: true });
    const revokedDeviceAccess = await fetch(`${api}/conversations`, {
      headers: {
        authorization: `Bearer ${secondDeviceSession.accessToken}`,
      },
    });
    assert.equal(revokedDeviceAccess.status, 401);
    const attemptedSelfRevoke = await fetch(
      `${api}/device-sessions/${session.sessionId}/revoke`,
      {
        method: "POST",
        headers: { authorization: `Bearer ${session.accessToken}` },
      },
    );
    assert.equal(attemptedSelfRevoke.status, 404);

    const authHeaders = {
      authorization: `Bearer ${session.accessToken}`,
      "content-type": "application/json",
    };
    const createResponse = await fetch(`${api}/conversations`, {
      method: "POST",
      headers: authHeaders,
      body: "{}",
    });
    assert.equal(createResponse.status, 201);
    const conversation = await createResponse.json();

    const unpairedActiveRun = await fetch(
      `${api}/conversations/${conversation.id}/active-run`,
    );
    assert.equal(unpairedActiveRun.status, 401);
    const emptyActiveRun = await fetch(
      `${api}/conversations/${conversation.id}/active-run`,
      { headers: authHeaders },
    );
    assert.equal(emptyActiveRun.status, 200);
    assert.equal(emptyActiveRun.headers.get("cache-control"), "no-store");
    assert.deepEqual(await emptyActiveRun.json(), { activeRun: null });

    const gatewayRequestsBeforeVoiceInput = gatewayRequests.length;
    const voiceInputResponse = await fetch(
      `${api}/conversations/${conversation.id}/messages`,
      {
        method: "POST",
        headers: { ...authHeaders, "idempotency-key": "turn-voice-input" },
        body: JSON.stringify({ text: "ทดสอบเสียง", source: "voice" }),
      },
    );
    assert.equal(voiceInputResponse.status, 400);
    assert.equal(
      gatewayRequests.length,
      gatewayRequestsBeforeVoiceInput,
      "the paired HTTP boundary rejects voice input before calling Core",
    );

    const firstMessageBody = JSON.stringify({ text: "วันนี้มีอะไร" });
    const firstResponse = await fetch(
      `${api}/conversations/${conversation.id}/messages`,
      {
        method: "POST",
        headers: { ...authHeaders, "idempotency-key": "turn-001" },
        body: firstMessageBody,
      },
    );
    assert.equal(firstResponse.status, 201);
    const firstRun = await firstResponse.json();
    assert.equal(firstRun.state, "accepted");

    const replayResponse = await fetch(
      `${api}/conversations/${conversation.id}/messages`,
      {
        method: "POST",
        headers: { ...authHeaders, "idempotency-key": "turn-001" },
        body: firstMessageBody,
      },
    );
    assert.equal(replayResponse.status, 201);
    const replayedRun = await replayResponse.json();
    assert.equal(replayedRun.runId, firstRun.runId);
    assert.equal(replayedRun.replayed, true);

    const changedReplay = await fetch(
      `${api}/conversations/${conversation.id}/messages`,
      {
        method: "POST",
        headers: { ...authHeaders, "idempotency-key": "turn-001" },
        body: JSON.stringify({ text: "ข้อความเปลี่ยน" }),
      },
    );
    assert.equal(changedReplay.status, 409);

    let firstStatus;
    for (let attempt = 0; attempt < 80; attempt += 1) {
      const statusResponse = await fetch(`${api}/runs/${firstRun.runId}`, {
        headers: authHeaders,
      });
      assert.equal(statusResponse.status, 200);
      firstStatus = await statusResponse.json();
      if (firstStatus.state === "completed" || firstStatus.state === "failed")
        break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.equal(firstStatus.state, "completed");

    const resumeConversationResponse = await fetch(`${api}/conversations`, {
      method: "POST",
      headers: authHeaders,
      body: "{}",
    });
    const resumeConversation = await resumeConversationResponse.json();
    assert.equal(resumeConversationResponse.status, 201);
    const resumeRun = conversationRepository.createRun({
      ownerId,
      deviceId,
      conversationId: resumeConversation.id,
      idempotencyKey: "same-tab-resume-fixture",
      inputHash: crypto.randomUUID(),
      text: "resume without provider replay",
    }).run;
    for (const [seq, state] of ["accepted", "running"].entries()) {
      conversationRepository.appendEvent(resumeRun.id, {
        contractVersion: "r4-ipc/0.2",
        runId: resumeRun.id,
        epoch: resumeRun.epoch,
        seq: seq + 1,
        timestamp: new Date().toISOString(),
        type: "run.state",
        data: { state },
      });
    }
    conversationRepository.appendEvent(resumeRun.id, {
      contractVersion: "r4-ipc/0.2",
      runId: resumeRun.id,
      epoch: resumeRun.epoch,
      seq: 3,
      timestamp: new Date().toISOString(),
      type: "text.delta",
      data: { text: "restored text" },
    });
    const activeRunResponse = await fetch(
      `${api}/conversations/${resumeConversation.id}/active-run`,
      { headers: authHeaders },
    );
    assert.equal(activeRunResponse.status, 200);
    assert.deepEqual(await activeRunResponse.json(), {
      activeRun: {
        runId: resumeRun.id,
        state: "running",
        lastEventSequence: 3,
      },
    });
    const foreignActiveRun = await fetch(
      `${api}/conversations/${resumeConversation.id}/active-run`,
      { headers: { authorization: `Bearer ${foreignSupabaseJwt}` } },
    );
    assert.equal(foreignActiveRun.status, 401);
    conversationRepository.appendEvent(resumeRun.id, {
      contractVersion: "r4-ipc/0.2",
      runId: resumeRun.id,
      epoch: resumeRun.epoch,
      seq: 4,
      timestamp: new Date().toISOString(),
      type: "run.state",
      data: { state: "completed" },
    });
    const completedRunSnapshot = await fetch(
      `${api}/conversations/${resumeConversation.id}/active-run`,
      { headers: authHeaders },
    );
    assert.deepEqual(await completedRunSnapshot.json(), { activeRun: null });

    const eventResponse = await fetch(`${api}/runs/${firstRun.runId}/events`, {
      headers: { ...authHeaders, "last-event-id": "2" },
    });
    assert.equal(eventResponse.status, 200);
    const eventText = await eventResponse.text();
    assert.match(eventText, /id: 5\nevent: core/);
    assert.doesNotMatch(eventText, /id: 1\nevent: core/);

    const unpairedEventBatch = await fetch(
      `${api}/runs/${firstRun.runId}/events/batch?afterSequence=0`,
    );
    assert.equal(unpairedEventBatch.status, 401);
    const invalidEventCursor = await fetch(
      `${api}/runs/${firstRun.runId}/events/batch?afterSequence=invalid`,
      { headers: authHeaders },
    );
    assert.equal(invalidEventCursor.status, 400);

    const deliveredEvents = [];
    let batchCursor = 0;
    let terminalBatch;
    for (let page = 0; page < 10; page += 1) {
      const batchResponse = await fetch(
        `${api}/runs/${firstRun.runId}/events/batch?afterSequence=${batchCursor}`,
        { headers: authHeaders },
      );
      assert.equal(batchResponse.status, 200);
      assert.equal(batchResponse.headers.get("cache-control"), "no-store");
      const batch = await batchResponse.json();
      assert.equal(batch.runId, firstRun.runId);
      assert.equal(batch.afterSequence, batchCursor);
      assert.ok(batch.items.length <= 8);
      assert.equal(
        batch.items.at(-1)?.sequence ?? batchCursor,
        batch.nextSequence,
      );
      deliveredEvents.push(...batch.items);
      batchCursor = batch.nextSequence;
      terminalBatch = batch;
      if (!batch.hasMore) break;
    }
    assert.equal(terminalBatch?.runTerminal, true);
    assert.equal(deliveredEvents.at(-1)?.event.type, "run.state");
    assert.equal(deliveredEvents.at(-1)?.event.data.state, "completed");
    assert.ok(deliveredEvents.some((item) => item.event.type === "text.final"));
    assert.deepEqual(
      deliveredEvents.map((item) => item.sequence),
      deliveredEvents.map((_item, index) => index + 1),
    );

    const messagesResponse = await fetch(
      `${api}/conversations/${conversation.id}/messages`,
      { headers: authHeaders },
    );
    const messages = await messagesResponse.json();
    assert.equal(messagesResponse.status, 200);
    assert.deepEqual(
      messages.map((message) => message.role),
      ["user", "assistant"],
    );
    assert.equal(messages[1].content, "ตอบกลับ 1");
    assert.equal(gatewayRequests.length, 1);
    assert.equal(
      gatewayRequests[0].grant.tools.includes("plugin.moodle.read"),
      false,
      "external provider tools must not be signed for unrelated requests",
    );
    assert.equal(
      gatewayRequests[0].grant.tools.includes("memory.search"),
      false,
      "Memory retrieval must not be authorized before owner opt-in",
    );
    assert.equal(
      gatewayRequests[0].grant.tools.includes("memory.auto-store"),
      false,
      "automatic capture must not be authorized before owner opt-in",
    );

    const connectorConversationResponse = await fetch(`${api}/conversations`, {
      method: "POST",
      headers: authHeaders,
      body: "{}",
    });
    assert.equal(connectorConversationResponse.status, 201);
    const connectorConversation = await connectorConversationResponse.json();
    const connectorRunResponse = await fetch(
      `${api}/conversations/${connectorConversation.id}/messages`,
      {
        method: "POST",
        headers: { ...authHeaders, "idempotency-key": "moodle-read-001" },
        body: JSON.stringify({ text: "Check my Moodle assignments" }),
      },
    );
    assert.equal(connectorRunResponse.status, 201);
    const connectorRun = await connectorRunResponse.json();
    let connectorStatus;
    for (let attempt = 0; attempt < 80; attempt += 1) {
      const statusResponse = await fetch(`${api}/runs/${connectorRun.runId}`, {
        headers: authHeaders,
      });
      connectorStatus = await statusResponse.json();
      if (["completed", "failed"].includes(connectorStatus.state)) break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.equal(
      connectorStatus.state,
      "completed",
      JSON.stringify({
        connectorStatus,
        moodleRequests: moodleRequests.length,
        connectorExecutionReceipts: connectorExecutionReceipts.length,
      }),
    );
    const connectorGatewayRequest = gatewayRequests.at(-1);
    assert.ok(
      connectorGatewayRequest.grant.tools.includes("plugin.moodle.read"),
    );
    assert.deepEqual(
      connectorGatewayRequest.coreInput.allowedTools
        .filter((tool) => tool.executorKey.startsWith("plugin."))
        .map((tool) => tool.publicName),
      ["get_moodle_assignments"],
    );
    assert.equal(moodleRequests.length, 1);
    assert.equal(moodleRequests[0].method, "POST");
    assert.equal(
      moodleRequests[0].fields.get("wsfunction"),
      "mod_assign_get_assignments",
    );
    assert.equal(
      moodleRequests[0].fields.get("wstoken"),
      "moodle-test-token-not-for-production",
    );
    assert.deepEqual(connectorExecutionReceipts.at(-1).data, {
      assignments: [
        {
          courseId: 55,
          courseName: "Systems Engineering",
          assignmentId: 88,
          title: "Architecture reflection",
          dueAt: "2026-10-13T12:00:00.000Z",
        },
      ],
      truncated: false,
    });
    const replayedConnector = await fetch(`${api}/internal/rev4/execute-tool`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${process.env.SYSTEM_INTERNAL_TOKEN}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(connectorExecutionRequests.at(-1)),
    });
    assert.equal(replayedConnector.status, 201);
    assert.equal((await replayedConnector.json()).errorCode, "UNAUTHORIZED");
    assert.equal(
      moodleRequests.length,
      1,
      "a completed run grant cannot be replayed",
    );
    const alteredConnectorReplay = structuredClone(
      connectorExecutionRequests.at(-1),
    );
    alteredConnectorReplay.proposal.arguments.dueBefore =
      "2026-10-21T00:00:00.000Z";
    const alteredConnectorResponse = await fetch(
      `${api}/internal/rev4/execute-tool`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${process.env.SYSTEM_INTERNAL_TOKEN}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(alteredConnectorReplay),
      },
    );
    assert.equal(alteredConnectorResponse.status, 201);
    assert.equal(
      (await alteredConnectorResponse.json()).errorCode,
      "UNAUTHORIZED",
    );
    assert.equal(moodleRequests.length, 1);

    const disabledAudio = await fetch(`${api}/audio/synthesize`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        conversationId: conversation.id,
        messageId: messages[1].id,
      }),
    });
    assert.equal(disabledAudio.status, 503);
    process.env.LOCAL_AUDIO_ENABLED = "true";

    const userMessageAudio = await fetch(`${api}/audio/synthesize`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        conversationId: conversation.id,
        messageId: messages[0].id,
      }),
    });
    assert.equal(userMessageAudio.status, 404);
    const clientSuppliedText = await fetch(`${api}/audio/synthesize`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        conversationId: conversation.id,
        messageId: messages[1].id,
        text: "อย่าอ่านข้อความจาก client",
      }),
    });
    assert.equal(clientSuppliedText.status, 400);
    const audioResponse = await fetch(`${api}/audio/synthesize`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        conversationId: conversation.id,
        messageId: messages[1].id,
      }),
    });
    assert.equal(audioResponse.status, 201);
    const synthesized = await audioResponse.json();
    assert.equal(synthesized.items.length, 1);
    assert.equal(ttsRequests.length, 1);
    assert.equal(ttsRequests[0].text, messages[1].content);
    assert.equal(ttsRequests[0].preferred_engine, "f5_thai");
    assert.equal(ttsAudioObjects.size, 0);

    const audioId = synthesized.items[0].audioId;
    const audioChunkResponse = await fetch(`${api}/audio/${audioId}/chunks/0`, {
      headers: { authorization: `Bearer ${session.accessToken}` },
    });
    assert.equal(audioChunkResponse.status, 200);
    assert.equal(
      audioChunkResponse.headers.get("cache-control"),
      "private, no-store",
    );
    const audioChunk = await audioChunkResponse.json();
    assert.equal(audioChunk.audioId, audioId);
    assert.equal(audioChunk.index, 0);
    assert.equal(audioChunk.offset, 0);
    assert.equal(audioChunk.chunkCount, 1);
    assert.equal(audioChunk.totalBytes, ttsWav.length);
    assert.equal(audioChunk.chunkByteLength, ttsWav.length);
    assert.equal(
      audioChunk.audioSha256,
      crypto.createHash("sha256").update(ttsWav).digest("hex"),
    );
    assert.equal(
      audioChunk.chunkSha256,
      crypto.createHash("sha256").update(ttsWav).digest("hex"),
    );
    assert.deepEqual(Buffer.from(audioChunk.audioBase64, "base64"), ttsWav);
    const missingAudioChunk = await fetch(`${api}/audio/${audioId}/chunks/1`, {
      headers: { authorization: `Bearer ${session.accessToken}` },
    });
    assert.equal(missingAudioChunk.status, 404);
    const audioDownload = await fetch(
      `${api}${synthesized.items[0].audioUrl}`,
      {
        headers: { authorization: `Bearer ${session.accessToken}` },
      },
    );
    assert.equal(audioDownload.status, 200);
    assert.equal(audioDownload.headers.get("content-type"), "audio/wav");
    assert.equal(
      audioDownload.headers.get("cache-control"),
      "private, no-store",
    );
    assert.equal(
      audioDownload.headers.get("x-content-type-options"),
      "nosniff",
    );
    assert.deepEqual(Buffer.from(await audioDownload.arrayBuffer()), ttsWav);

    const streamedAudioMessage = await fetch(
      `${api}/conversations/${conversation.id}/messages`,
      {
        method: "POST",
        headers: { ...authHeaders, "idempotency-key": "turn-audio-stream" },
        body: JSON.stringify({
          text: "เล่นเสียงระหว่างตอบ",
          enableAudio: true,
        }),
      },
    );
    const streamedAudioRun = await streamedAudioMessage.json();
    assert.equal(streamedAudioMessage.status, 201);
    for (let attempt = 0; attempt < 80; attempt += 1) {
      const statusResponse = await fetch(
        `${api}/runs/${streamedAudioRun.runId}`,
        { headers: authHeaders },
      );
      const current = await statusResponse.json();
      if (current.state === "completed" || current.state === "failed") break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    const streamedEventsResponse = await fetch(
      `${api}/runs/${streamedAudioRun.runId}/events`,
      { headers: { ...authHeaders, "last-event-id": "0" } },
    );
    assert.equal(streamedEventsResponse.status, 200);
    const streamedEvents = (await streamedEventsResponse.text())
      .split("\n")
      .filter((line) => line.startsWith("data: "))
      .map((line) => JSON.parse(line.slice(6)));
    const streamedAudioEvent = streamedEvents.find(
      (event) => event.type === "audio.chunk",
    );
    const streamedBehaviorEvent = streamedEvents.find(
      (event) => event.type === "behavior.intent",
    );
    assert.ok(
      streamedAudioEvent,
      JSON.stringify(
        streamedEvents.map((event) => ({ type: event.type, data: event.data })),
      ),
    );
    assert.ok(streamedBehaviorEvent);
    assert.equal(streamedAudioEvent.data.chunkIndex, 0);
    const streamedAudioGatewayRequest = gatewayRequests.find(
      (request) => request.coreInput.messageId === streamedAudioRun.messageId,
    );
    assert.ok(streamedAudioGatewayRequest);
    assert.equal(
      streamedAudioEvent.data.utteranceId,
      streamedAudioGatewayRequest.coreInput.messageId,
    );
    assert.equal(
      streamedBehaviorEvent.data.chunkId,
      streamedAudioEvent.data.chunkId,
    );
    assert.equal(streamedAudioGatewayRequest.options.enableAudio, true);
    const streamedAudioObjectId = streamedAudioEvent.data.audioObjectId;
    const streamedAudioDownload = await fetch(
      `${api}/audio/${streamedAudioObjectId}`,
      { headers: { authorization: `Bearer ${session.accessToken}` } },
    );
    assert.equal(streamedAudioDownload.status, 200);
    assert.deepEqual(
      Buffer.from(await streamedAudioDownload.arrayBuffer()),
      ttsWav,
    );

    const sameOwnerPairingCode = sessionService.createPairingCode(ownerId);
    const sameOwnerPair = await fetch(`${api}/device-sessions/pair`, {
      method: "POST",
      headers: supabaseHeaders,
      body: JSON.stringify({
        code: sameOwnerPairingCode,
        deviceId: "30000000-0000-4000-8000-000000000006",
      }),
    });
    assert.equal(sameOwnerPair.status, 201);
    const sameOwnerSession = await sameOwnerPair.json();
    const otherSessionAudio = await fetch(`${api}/audio/${audioId}`, {
      headers: { authorization: `Bearer ${sameOwnerSession.accessToken}` },
    });
    assert.equal(otherSessionAudio.status, 404);
    const otherSessionAudioChunk = await fetch(
      `${api}/audio/${audioId}/chunks/0`,
      { headers: { authorization: `Bearer ${sameOwnerSession.accessToken}` } },
    );
    assert.equal(otherSessionAudioChunk.status, 404);
    const otherSessionStreamedAudio = await fetch(
      `${api}/audio/${streamedAudioObjectId}`,
      { headers: { authorization: `Bearer ${sameOwnerSession.accessToken}` } },
    );
    assert.equal(otherSessionStreamedAudio.status, 404);

    const secondMessage = await fetch(
      `${api}/conversations/${conversation.id}/messages`,
      {
        method: "POST",
        headers: { ...authHeaders, "idempotency-key": "turn-002" },
        body: JSON.stringify({ text: "แล้วงานล่ะ" }),
      },
    );
    const secondRun = await secondMessage.json();
    assert.equal(secondMessage.status, 201);
    for (let attempt = 0; attempt < 80; attempt += 1) {
      const statusResponse = await fetch(`${api}/runs/${secondRun.runId}`, {
        headers: authHeaders,
      });
      if ((await statusResponse.json()).state === "completed") break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    const secondTurnGatewayRequest = gatewayRequests.find(
      (request) => request.coreInput.input.text === "แล้วงานล่ะ",
    );
    assert.ok(secondTurnGatewayRequest);
    assert.deepEqual(
      secondTurnGatewayRequest.coreInput.history.map((message) => message.role),
      ["user", "assistant", "user", "assistant"],
    );

    const pendingMessage = await fetch(
      `${api}/conversations/${conversation.id}/messages`,
      {
        method: "POST",
        headers: { ...authHeaders, "idempotency-key": "turn-cancel" },
        body: JSON.stringify({ text: "cancel now" }),
      },
    );
    const pendingRun = await pendingMessage.json();
    assert.equal(pendingMessage.status, 201);
    await cancelRunStarted;
    const cancelledResponse = await fetch(
      `${api}/runs/${pendingRun.runId}/cancel`,
      { method: "POST", headers: authHeaders },
    );
    assert.equal(cancelledResponse.status, 201);
    assert.deepEqual(await cancelledResponse.json(), { cancelled: true });
    const cancelledStatus = await fetch(`${api}/runs/${pendingRun.runId}`, {
      headers: authHeaders,
    });
    assert.equal(cancelledStatus.headers.get("cache-control"), "no-store");
    const cancelledMetadata = Rev4RunStatusSchema.parse(
      await cancelledStatus.json(),
    );
    assert.equal(cancelledMetadata.state, "cancelled");
    assert.equal(cancelledMetadata.id, pendingRun.runId);

    const otherOwner = "10000000-0000-4000-8000-000000000002";
    const otherDevice = "30000000-0000-4000-8000-000000000002";
    const otherCode = sessionService.createPairingCode(otherOwner);
    const otherPair = await fetch(`${api}/device-sessions/pair`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${foreignSupabaseJwt}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ code: otherCode, deviceId: otherDevice }),
    });
    assert.equal(otherPair.status, 401);
    const originalSessionStillActive = await fetch(`${api}/conversations`, {
      headers: { authorization: `Bearer ${session.accessToken}` },
    });
    assert.equal(originalSessionStillActive.status, 200);

    const refreshCode = sessionService.createPairingCode(ownerId);
    const refreshPair = await fetch(`${api}/device-sessions/pair`, {
      method: "POST",
      headers: supabaseHeaders,
      body: JSON.stringify({
        code: refreshCode,
        deviceId: "30000000-0000-4000-8000-000000000003",
      }),
    });
    assert.equal(refreshPair.status, 201);
    const refreshSession = await refreshPair.json();
    LocalDatabase.getInstance()
      .db.prepare(
        "UPDATE rev4_device_sessions SET access_expires_at = ? WHERE session_id = ?",
      )
      .run("2000-01-01T00:00:00.000Z", refreshSession.sessionId);
    const expiredAccess = await fetch(`${api}/device-sessions`, {
      headers: {
        authorization: `Bearer ${refreshSession.accessToken}`,
      },
    });
    assert.equal(expiredAccess.status, 401);

    const refreshed = await fetch(`${api}/device-sessions/refresh`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ refreshToken: refreshSession.refreshToken }),
    });
    assert.equal(refreshed.status, 201);
    const rotated = await refreshed.json();
    const refreshedAccess = await fetch(`${api}/device-sessions`, {
      headers: { authorization: `Bearer ${rotated.accessToken}` },
    });
    assert.equal(refreshedAccess.status, 200);

    const refreshReplay = await fetch(`${api}/device-sessions/refresh`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ refreshToken: refreshSession.refreshToken }),
    });
    assert.equal(refreshReplay.status, 401);
    const revokedAfterReplay = await fetch(`${api}/conversations`, {
      headers: { authorization: `Bearer ${rotated.accessToken}` },
    });
    assert.equal(revokedAfterReplay.status, 401);

    const supabaseConversationResponse = await fetch(`${api}/conversations`, {
      method: "POST",
      headers: supabaseHeaders,
      body: "{}",
    });
    assert.equal(supabaseConversationResponse.status, 401);
    for (const route of [
      "/system-data/v1/profile",
      "/system-data/v1/tasks",
      "/runs/30000000-0000-4000-8000-000000000099",
      "/reminders",
      "/system-data/v1/memory/preferences",
      "/system-data/v1/files",
      "/system-data/v1/plugins",
    ]) {
      const rejected = await fetch(`${api}${route}`, {
        headers: supabaseHeaders,
      });
      assert.equal(rejected.status, 401, `Supabase JWT reached ${route}`);
    }
    const audioRejected = await fetch(`${api}/audio/synthesize`, {
      method: "POST",
      headers: supabaseHeaders,
      body: JSON.stringify({}),
    });
    assert.equal(audioRejected.status, 401);
    for (const route of ["/tasks", "/events", "/notes", "/auth/profile"]) {
      const disabled = await fetch(`${api}${route}`, {
        headers: supabaseHeaders,
      });
      assert.equal(
        disabled.status,
        404,
        `legacy route remained open: ${route}`,
      );
    }
    const legacyAiRun = await fetch(`${api}/ai-runs/g07-smoke`, {
      method: "POST",
      headers: { ...supabaseHeaders, "idempotency-key": crypto.randomUUID() },
      body: "{}",
    });
    assert.equal(legacyAiRun.status, 404);

    const revokeRunPairingCode = sessionService.createPairingCode(ownerId);
    const revokeRunPairing = await fetch(`${api}/device-sessions/pair`, {
      method: "POST",
      headers: supabaseHeaders,
      body: JSON.stringify({
        code: revokeRunPairingCode,
        deviceId: "30000000-0000-4000-8000-000000000011",
      }),
    });
    assert.equal(revokeRunPairing.status, 201);
    const revokeRunSession = await revokeRunPairing.json();
    const revokeRunHeaders = {
      authorization: `Bearer ${revokeRunSession.accessToken}`,
      "content-type": "application/json",
    };
    const revokeRunConversationResponse = await fetch(`${api}/conversations`, {
      method: "POST",
      headers: revokeRunHeaders,
      body: "{}",
    });
    assert.equal(revokeRunConversationResponse.status, 201);
    const revokeRunConversation = await revokeRunConversationResponse.json();
    const revokeRunSubmit = await fetch(
      `${api}/conversations/${revokeRunConversation.id}/messages`,
      {
        method: "POST",
        headers: { ...revokeRunHeaders, "idempotency-key": "revoke-run-1" },
        body: JSON.stringify({ text: "pause for revoke" }),
      },
    );
    assert.equal(revokeRunSubmit.status, 201);
    const submittedRevokeRun = await revokeRunSubmit.json();
    let revokeGrantRequest;
    let revokeWaitTimer;
    try {
      revokeGrantRequest = await Promise.race([
        revocationRunStarted,
        new Promise((_, reject) => {
          revokeWaitTimer = setTimeout(
            () =>
              reject(new Error("Gateway did not hold the revoke test run.")),
            5000,
          );
        }),
      ]);
    } finally {
      clearTimeout(revokeWaitTimer);
    }
    assert.equal(revokeGrantRequest.grant.runId, submittedRevokeRun.runId);
    const revokeSessionResponse = await fetch(`${api}/device-sessions/revoke`, {
      method: "POST",
      headers: { authorization: `Bearer ${revokeRunSession.accessToken}` },
    });
    assert.equal(revokeSessionResponse.status, 201);
    assert.deepEqual(await revokeSessionResponse.json(), { revoked: true });
    assert.ok(gatewayCancelRequests.includes(submittedRevokeRun.runId));
    const revokedGrantAttempt = await fetch(
      `${api}/internal/rev4/execute-tool`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${process.env.SYSTEM_INTERNAL_TOKEN}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          grant: revokeGrantRequest.grant,
          proposal: {
            runId: revokeGrantRequest.grant.runId,
            epoch: revokeGrantRequest.grant.epoch,
            stepId: crypto.randomUUID(),
            executorKey: "tasks.today.read",
            schemaVersion: "1",
            arguments: {},
          },
        }),
      },
    );
    assert.equal(revokedGrantAttempt.status, 201);
    assert.equal((await revokedGrantAttempt.json()).errorCode, "UNAUTHORIZED");
    assert.equal(
      LocalDatabase.getInstance()
        .db.prepare("SELECT state FROM rev4_runs WHERE id = ?")
        .get(submittedRevokeRun.runId).state,
      "cancelled",
    );

    process.env.LOCAL_MEMORY_ENABLED = "true";
    process.env.LOCAL_VECTOR_MEMORY_ENABLED = "true";
    process.env.LOCAL_MEMORY_EMBEDDING_MODEL_KEY = "p08-test-embedding-768";
    process.env.LOCAL_MEMORY_AUTO_STORE_ENABLED = "true";
    const memoryPreferencesResponse = await fetch(
      `${api}/system-data/v1/memory/preferences`,
      {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({
          search_enabled: true,
          automatic_capture_enabled: true,
        }),
      },
    );
    assert.equal(memoryPreferencesResponse.status, 200);
    const memoryPreferences = await memoryPreferencesResponse.json();
    assert.equal(memoryPreferences.search_enabled, true);
    assert.equal(memoryPreferences.automatic_capture_enabled, true);
    assert.equal(memoryPreferences.search_available, true);
    assert.equal(memoryPreferences.automatic_capture_available, true);
    assert.ok(Date.parse(memoryPreferences.updated_at));
    const memoryConversationResponse = await fetch(`${api}/conversations`, {
      method: "POST",
      headers: authHeaders,
      body: "{}",
    });
    assert.equal(memoryConversationResponse.status, 201);
    const memoryConversation = await memoryConversationResponse.json();
    const stageRequestCount = gatewayRequests.length + 1;
    const stageRunResponse = await fetch(
      `${api}/conversations/${memoryConversation.id}/messages`,
      {
        method: "POST",
        headers: { ...authHeaders, "idempotency-key": "memory-stage-001" },
        body: JSON.stringify({ text: "ช่วยจำว่า ผมชอบกาแฟดำ" }),
      },
    );
    assert.equal(stageRunResponse.status, 201);
    for (let attempt = 0; attempt < 80; attempt += 1) {
      if (gatewayRequests.length >= stageRequestCount) break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal(gatewayRequests.length, stageRequestCount);
    assert.ok(gatewayRequests.at(-1).grant.tools.includes("memory.stage"));
    assert.equal(
      gatewayRequests.at(-1).grant.tools.includes("memory.auto-store"),
      false,
      "explicit staging must not also receive the automatic store capability",
    );

    const autoStoreRequestCount = gatewayRequests.length + 1;
    const autoStoreRunResponse = await fetch(
      `${api}/conversations/${memoryConversation.id}/messages`,
      {
        method: "POST",
        headers: { ...authHeaders, "idempotency-key": "memory-auto-001" },
        body: JSON.stringify({ text: "ผมชอบชาเขียว" }),
      },
    );
    assert.equal(autoStoreRunResponse.status, 201);
    for (let attempt = 0; attempt < 80; attempt += 1) {
      if (gatewayRequests.length >= autoStoreRequestCount) break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal(gatewayRequests.length, autoStoreRequestCount);
    assert.ok(gatewayRequests.at(-1).grant.tools.includes("memory.auto-store"));
    assert.equal(
      gatewayRequests.at(-1).grant.tools.includes("memory.stage"),
      false,
    );

    const audioForPurge = await fetch(`${api}/audio/synthesize`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        conversationId: conversation.id,
        messageId: messages[1].id,
      }),
    });
    assert.equal(audioForPurge.status, 201);
    const audioForPurgeBody = await audioForPurge.json();
    const tombstonePage = await fetch(
      `${api}/conversations/recovery/tombstones?limit=500`,
      { headers: authHeaders },
    );
    assert.equal(tombstonePage.status, 200);
    assert.deepEqual(await tombstonePage.json(), []);
    const invalidTombstoneCursor = await fetch(
      `${api}/conversations/recovery/tombstones?limit=501`,
      { headers: authHeaders },
    );
    assert.equal(invalidTombstoneCursor.status, 400);
    const releaseWithoutBackupRetirement = await fetch(
      `${api}/conversations/recovery/tombstones/${conversation.id}/release`,
      {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ allOlderBackupsRetired: false }),
      },
    );
    assert.equal(releaseWithoutBackupRetirement.status, 400);
    const releaseAfterBackupRetirement = await fetch(
      `${api}/conversations/recovery/tombstones/${conversation.id}/release`,
      {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ allOlderBackupsRetired: true }),
      },
    );
    assert.equal(releaseAfterBackupRetirement.status, 201);
    assert.deepEqual(await releaseAfterBackupRetirement.json(), {
      success: true,
      conversationId: conversation.id,
    });
    const replayTombstones = await fetch(
      `${api}/conversations/recovery/tombstones/replay`,
      { method: "POST", headers: authHeaders },
    );
    assert.equal(replayTombstones.status, 201);
    assert.deepEqual(await replayTombstones.json(), {
      success: true,
      tombstonesChecked: 0,
      replayed: 0,
    });
    const deleteConversation = await fetch(
      `${api}/conversations/${conversation.id}`,
      { method: "DELETE", headers: authHeaders },
    );
    assert.equal(deleteConversation.status, 200);
    const purgedAudio = await fetch(
      `${api}${audioForPurgeBody.items[0].audioUrl}`,
      { headers: { authorization: `Bearer ${session.accessToken}` } },
    );
    assert.equal(purgedAudio.status, 404);
  } finally {
    releaseRevocationRun?.();
    await app.close();
    globalThis.fetch = originalFetch;
    await close(gateway);
    await close(ttsServer);
    await close(supabaseAuthServer);
    for (const [name, value] of Object.entries({
      LOCAL_DB_PATH: previous.localDbPath,
      AI_GATEWAY_URL: previous.gatewayUrl,
      AI_GATEWAY_TOKEN: previous.gatewayToken,
      SUPABASE_URL: previous.supabaseUrl,
      SUPABASE_PUBLISHABLE_KEY: previous.supabaseKey,
      SYSTEM_INTERNAL_TOKEN: previous.systemToken,
      REV4_GRANT_KEY_ID: previous.grantKeyId,
      REV4_GRANT_PRIVATE_KEY_PEM_B64: previous.grantPrivate,
      REV4_GRANT_PUBLIC_KEY_PEM_B64: previous.grantPublic,
      LOCAL_AUDIO_ENABLED: previous.localAudioEnabled,
      LOCAL_TTS_BASE_URL: previous.localTtsBaseUrl,
      LOCAL_TTS_AUTH_TOKEN: previous.localTtsAuthToken,
      LOCAL_MEMORY_ENABLED: previous.localMemoryEnabled,
      LOCAL_VECTOR_MEMORY_ENABLED: previous.localVectorMemoryEnabled,
      LOCAL_MEMORY_EMBEDDING_MODEL_KEY: previous.localMemoryEmbeddingModelKey,
      LOCAL_MEMORY_AUTO_STORE_ENABLED: previous.localMemoryAutoStoreEnabled,
      SYSTEM_READONLY_PLUGINS_ENABLED: previous.readonlyPluginsEnabled,
      SYSTEM_CONNECTOR_OWNER_ID: previous.connectorOwnerId,
      SYSTEM_DATA_BACKEND: previous.systemDataBackend,
      MOODLE_BASE_URL: previous.moodleBaseUrl,
      MOODLE_WS_TOKEN: previous.moodleToken,
    })) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});
