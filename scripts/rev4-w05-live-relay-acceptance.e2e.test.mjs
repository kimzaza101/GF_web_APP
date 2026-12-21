import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import test from "node:test";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { createGatewayApp } from "../infra/home-ai-gateway/src/app.mjs";
import { loadConfig } from "../infra/home-ai-gateway/src/config.mjs";
import { buildMemoryEmbeddingModelKey } from "../infra/home-ai-gateway/src/rev4/memory-embedding-profile.mjs";
import { HttpSystemPort } from "../infra/home-ai-gateway/src/rev4/http-system-port.mjs";
import { FakeModelProvider } from "../infra/home-ai-gateway/src/rev4/model-provider.mjs";
import {
  generateRelayKeyPair,
  openRelayJson,
  sealRelayPayload,
} from "../apps/client/src/app/core/relay-crypto.mjs";
import { executeRelayJob } from "../infra/home-ai-worker/src/relay-worker.mjs";
import { dispatchSystemRelayRequest } from "../infra/home-ai-worker/src/relay-protocol.mjs";

const ownerId = "10000000-0000-4000-8000-000000000051";
const deviceId = "30000000-0000-4000-8000-000000000051";
const relayPcDeviceId = "40000000-0000-4000-8000-000000000051";
const relayPcKeyId = "w05-e153-pc-key";
const relayClientKeyId = "w05-e153-client-key";
const databaseDirectory = path.resolve(process.cwd(), ".cache", "test-dbs");
const databasePath = path.join(
  databaseDirectory,
  `rev4-w05-live-relay-acceptance-${process.pid}-${crypto.randomUUID()}.db`,
);

const environmentKeys = [
  "LOCAL_DB_PATH",
  "SYSTEM_INTERNAL_TOKEN",
  "AI_GATEWAY_URL",
  "AI_GATEWAY_TOKEN",
  "LOCAL_AUDIO_ENABLED",
  "REV4_GRANT_KEY_ID",
  "REV4_GRANT_PRIVATE_KEY_PEM_B64",
  "REV4_GRANT_PUBLIC_KEY_PEM_B64",
  "LOCAL_MEMORY_ENABLED",
  "LOCAL_VECTOR_MEMORY_ENABLED",
  "LOCAL_MEMORY_EMBEDDING_MODEL_KEY",
  "LOCAL_MEMORY_AUTO_STORE_ENABLED",
  "EMBEDDING_MODEL_DIGEST",
  "LOCAL_FILE_STORAGE_ENABLED",
  "LOCAL_DOCUMENT_RAG_ENABLED",
  "SYSTEM_READONLY_PLUGINS_ENABLED",
];

async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  return address.port;
}

async function listen(server, port) {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  return `http://127.0.0.1:${server.address().port}`;
}

async function closeServer(server) {
  if (!server?.listening) return;
  await new Promise((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections?.();
  });
}

test(
  "W05/G08/G09A/AUTH-01 E2E: paired session lifecycle, encrypted HPKE relay event-batch streaming, first-text latency, mid-stream reload reattachment with zero duplicates, mid-stream cancellation, idempotent retry, and signed today-read",
  { timeout: 60_000 },
  async () => {
    const originalEnvironment = new Map(
      environmentKeys.map((key) => [key, process.env[key]]),
    );
    const systemToken = crypto.randomBytes(32).toString("base64url");
    const gatewayToken = crypto.randomBytes(32).toString("base64url");
    const signingKeys = crypto.generateKeyPairSync("ed25519");
    fs.mkdirSync(databaseDirectory, { recursive: true });
    process.env.LOCAL_DB_PATH = databasePath;
    process.env.SYSTEM_INTERNAL_TOKEN = systemToken;
    process.env.AI_GATEWAY_TOKEN = gatewayToken;
    process.env.LOCAL_AUDIO_ENABLED = "false";
    process.env.REV4_GRANT_KEY_ID = "w05-e153-grant-key";
    process.env.REV4_GRANT_PRIVATE_KEY_PEM_B64 = Buffer.from(
      signingKeys.privateKey.export({ type: "pkcs8", format: "pem" }),
    ).toString("base64");
    process.env.REV4_GRANT_PUBLIC_KEY_PEM_B64 = Buffer.from(
      signingKeys.publicKey.export({ type: "spki", format: "pem" }),
    ).toString("base64");
    const embeddingModel = "embeddinggemma:latest";
    const embeddingModelDigest = "ab".repeat(32);
    const embeddingModelKey = buildMemoryEmbeddingModelKey(
      embeddingModel,
      embeddingModelDigest,
    );
    process.env.LOCAL_MEMORY_ENABLED = "true";
    process.env.LOCAL_VECTOR_MEMORY_ENABLED = "true";
    process.env.LOCAL_MEMORY_EMBEDDING_MODEL_KEY = embeddingModelKey;
    process.env.LOCAL_MEMORY_AUTO_STORE_ENABLED = "true";
    process.env.EMBEDDING_MODEL_DIGEST = embeddingModelDigest;
    process.env.LOCAL_FILE_STORAGE_ENABLED = "true";
    process.env.LOCAL_DOCUMENT_RAG_ENABLED = "true";
    process.env.SYSTEM_READONLY_PLUGINS_ENABLED = "false";

    let app;
    let gatewayServer;
    const { LocalDatabase } =
      await import("../apps/api/dist/local-data/database.js");

    try {
      const apiPort = await freePort();
      const gatewayPort = await freePort();
      process.env.AI_GATEWAY_URL = `http://127.0.0.1:${gatewayPort}`;

      const config = loadConfig({
        GATEWAY_TOKEN: gatewayToken,
        PORT: String(gatewayPort),
        HOST: "127.0.0.1",
        AI_VECTOR_MEMORY_ENABLED: "true",
        AI_AUTOMATIC_MEMORY_ENABLED: "true",
        AI_MEMORY_MIN_SIMILARITY: "0.35",
        AI_MEMORY_EMBEDDING_MODEL_KEY: embeddingModelKey,
        EMBEDDING_MODEL: embeddingModel,
        EMBEDDING_MODEL_DIGEST: embeddingModelDigest,
        LOCAL_AUDIO_ENABLED: "false",
      });

      let modelStreamCalls = 0;
      const modelProvider = new FakeModelProvider({
        dimensions: 512,
        defaultResponse:
          "สวัสดีค่ะ นี่คือคำตอบสตรีมผ่าน HPKE Relay ย่อหน้าที่ 1. ย่อหน้าที่ 2 สำหรับตรวจสอบการต่อสตรีมเดิมโดยไม่ส่งซ้ำ. ย่อหน้าที่ 3 สรุปผลการทดสอบ W05 สมบูรณ์ค่ะ.",
        tokenDelayMs: 40,
      });
      const originalStreamText = modelProvider.streamText.bind(modelProvider);
      modelProvider.streamText = async function* (options) {
        modelStreamCalls += 1;
        yield* originalStreamText(options);
      };

      const { AppModule } = await import("../apps/api/dist/app.module.js");
      app = await NestFactory.create(AppModule, {
        logger: false,
        bodyParser: false,
      });
      app.useBodyParser("json", { limit: "4mb" });
      await app.init();
      await app.listen(apiPort, "127.0.0.1");
      const apiBaseUrl = `http://127.0.0.1:${apiPort}`;

      const { LocalSessionService } =
        await import("../apps/api/dist/local-auth/local-session.service.js");
      const { ProfilesRepository } =
        await import("../apps/api/dist/local-data/profiles.repository.js");
      const { TasksRepository } =
        await import("../apps/api/dist/local-data/tasks.repository.js");
      const { EventsRepository } =
        await import("../apps/api/dist/local-data/events.repository.js");
      const sessions = app.get(LocalSessionService);
      const profiles = app.get(ProfilesRepository);
      const tasks = app.get(TasksRepository);
      const eventsRepo = app.get(EventsRepository);
      const localDatabase = app.get(LocalDatabase);

      profiles.upsert(ownerId, {
        display_name: "W05 Owner",
        timezone: "Asia/Bangkok",
        locale: "th-TH",
      });

      const todayIso = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Bangkok",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date());

      tasks.create(ownerId, {
        title: "W05 Today Agenda Task",
        priority: "high",
        due_date: todayIso,
      });
      eventsRepo.create(ownerId, {
        title: "W05 Today Agenda Meeting",
        start_at: `${todayIso}T09:00:00+07:00`,
        end_at: `${todayIso}T10:00:00+07:00`,
        all_day: false,
      });

      const systemPort = new HttpSystemPort({
        systemBaseUrl: apiBaseUrl,
        token: systemToken,
        embeddingModelKey,
      });

      const gateway = createGatewayApp(config, {
        modelProvider,
        systemPort,
      });
      gatewayServer = gateway.server;
      await listen(gatewayServer, gatewayPort);

      // 1. AUTH-01: Unpaired access must be rejected with 401
      const unpairedResp = await fetch(`${apiBaseUrl}/conversations`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      assert.equal(unpairedResp.status, 401);

      // Fresh pairing & token rotation
      const pairingCode = sessions.createPairingCode(ownerId);
      const pairResp = await fetch(`${apiBaseUrl}/device-sessions/pair`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: pairingCode, deviceId }),
      });
      assert.equal(pairResp.status, 201);
      const initialSession = await pairResp.json();
      assert.ok(initialSession.accessToken);
      assert.ok(initialSession.refreshToken);

      const refreshResp = await fetch(`${apiBaseUrl}/device-sessions/refresh`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          refreshToken: initialSession.refreshToken,
        }),
      });
      assert.equal(refreshResp.status, 201);
      const session = await refreshResp.json();
      assert.notEqual(session.accessToken, initialSession.accessToken);

      // Prepare HPKE relay keys and helper
      const relayPcKeys = await generateRelayKeyPair();
      const relayClientKeys = await generateRelayKeyPair();
      const relayWorkerConfig = {
        relayPcDeviceId,
        relayPcKeyId,
        relayPcPublicKey: relayPcKeys.publicKey,
        relayPcPrivateKey: relayPcKeys.privateKey,
      };

      async function sendViaEncryptedRelay({
        method,
        path: reqPath,
        headers = {},
        body = null,
        accessToken = session.accessToken,
      }) {
        const relayRequestId = crypto.randomUUID();
        const relayLeaseToken = crypto.randomUUID();
        const relayExpiresAt = new Date(Date.now() + 120_000).toISOString();
        const requestContext = {
          schema: 1,
          request_id: relayRequestId,
          owner_id: ownerId,
          direction: "phone-to-pc-request",
          expires_at: relayExpiresAt,
          recipient_device_id: relayPcDeviceId,
          recipient_key_id: relayPcKeyId,
        };
        const systemRequest = {
          version: 1,
          method,
          path: reqPath,
          authorization: accessToken,
          headers,
          body,
        };
        const requestEnvelope = await sealRelayPayload(
          relayPcKeys.publicKey,
          requestContext,
          JSON.stringify(systemRequest),
        );
        let resultEnvelope = null;
        const relayOutcome = await executeRelayJob(
          {
            request_id: relayRequestId,
            owner_id: ownerId,
            device_id: deviceId,
            client_key_id: relayClientKeyId,
            client_public_key: relayClientKeys.publicKey,
            pc_key_id: relayPcKeyId,
            expires_at: relayExpiresAt,
            attempt_count: 1,
            lease_token: relayLeaseToken,
            request_envelope: requestEnvelope,
          },
          relayWorkerConfig,
          {
            dispatch: (request, signal) =>
              dispatchSystemRelayRequest(request, {
                systemBaseUrl: apiBaseUrl,
                fetchImpl: fetch,
                signal,
              }),
            async completeJob(completion) {
              assert.equal(completion.p_request_id, relayRequestId);
              assert.equal(completion.p_lease_token, relayLeaseToken);
              assert.equal(completion.p_status, "succeeded");
              resultEnvelope = completion.p_response_envelope;
              return { acknowledged: true };
            },
          },
        );
        assert.equal(relayOutcome.status, "succeeded");
        assert.ok(resultEnvelope);
        const resultContext = {
          ...requestContext,
          direction: "pc-to-phone-result",
          recipient_device_id: deviceId,
          recipient_key_id: relayClientKeyId,
        };
        const opened = await openRelayJson(
          relayClientKeys.privateKey,
          resultEnvelope,
          resultContext,
        );
        return {
          status: opened.status,
          headers: opened.headers,
          json: opened.body ? JSON.parse(opened.body) : null,
        };
      }

      // Create conversation via encrypted HPKE relay
      const convRelay = await sendViaEncryptedRelay({
        method: "POST",
        path: "/conversations",
        body: "{}",
      });
      assert.equal(convRelay.status, 201);
      const conversationId = convRelay.json.id;
      assert.ok(conversationId);

      // 2. Signed Today-Read (G09A) via Encrypted HPKE Relay
      const agendaSubmit = await sendViaEncryptedRelay({
        method: "POST",
        path: `/conversations/${conversationId}/messages`,
        headers: {
          "Idempotency-Key": "w05-e153-agenda-today-read",
        },
        body: JSON.stringify({ text: "วันนี้มีอะไรบ้าง" }),
      });
      assert.equal(agendaSubmit.status, 201);
      assert.equal(agendaSubmit.json.replayed, false);
      const agendaRunId = agendaSubmit.json.runId;

      let agendaCursor = 0;
      const agendaEvents = [];
      const agendaDeadline = Date.now() + 10_000;
      while (Date.now() < agendaDeadline) {
        const batchRelay = await sendViaEncryptedRelay({
          method: "GET",
          path: `/runs/${agendaRunId}/events/batch?afterSequence=${agendaCursor}`,
        });
        assert.equal(batchRelay.status, 200);
        agendaEvents.push(...batchRelay.json.items.map((i) => i.event));
        agendaCursor = batchRelay.json.nextSequence;
        if (batchRelay.json.runTerminal) break;
        await new Promise((r) => setTimeout(r, 15));
      }
      assert.ok(
        agendaEvents.some(
          (e) =>
            e.type === "tool.proposal" &&
            e.data.executorKey === "agenda.today.read",
        ),
      );
      const agendaFinalText =
        agendaEvents.find((e) => e.type === "text.final")?.data.text || "";
      assert.match(agendaFinalText, /W05 Today Agenda Task/u);
      assert.match(agendaFinalText, /W05 Today Agenda Meeting/u);

      // 3. Streaming Run + First-Text Latency + Mid-Stream Reload/Reattach + Idempotent Retry
      const streamCallsBefore = modelStreamCalls;
      const submitStartMs = performance.now();
      const streamSubmit = await sendViaEncryptedRelay({
        method: "POST",
        path: `/conversations/${conversationId}/messages`,
        headers: {
          "Idempotency-Key": "w05-e153-stream-reattach-run",
        },
        body: JSON.stringify({
          text: "ช่วยอธิบายการต่อสตรีมเดิมผ่าน HPKE Relay",
        }),
      });
      assert.equal(streamSubmit.status, 201);
      assert.equal(streamSubmit.json.replayed, false);
      const streamRunId = streamSubmit.json.runId;

      // Read until first non-empty text.delta arrives (measuring first-text latency)
      let streamCursor = 0;
      const preReloadDeltas = [];
      let firstTextLatencyMs = null;
      const firstDeltaDeadline = Date.now() + 10_000;
      while (preReloadDeltas.length === 0 && Date.now() < firstDeltaDeadline) {
        const batchRelay = await sendViaEncryptedRelay({
          method: "GET",
          path: `/runs/${streamRunId}/events/batch?afterSequence=${streamCursor}`,
        });
        assert.equal(batchRelay.status, 200);
        for (const item of batchRelay.json.items) {
          if (
            item.event.type === "text.delta" &&
            item.event.data.text.length > 0
          ) {
            if (firstTextLatencyMs === null) {
              firstTextLatencyMs = Number(
                (performance.now() - submitStartMs).toFixed(2),
              );
            }
            preReloadDeltas.push(item.event.data.text);
          }
        }
        streamCursor = batchRelay.json.nextSequence;
        if (preReloadDeltas.length === 0) {
          await new Promise((r) => setTimeout(r, 15));
        }
      }
      assert.ok(preReloadDeltas.length > 0);
      assert.ok(firstTextLatencyMs !== null && firstTextLatencyMs > 0);

      // Simulate mid-stream page reload / network reconnect: check active-run snapshot via HPKE relay
      const activeRunSnap = await sendViaEncryptedRelay({
        method: "GET",
        path: `/conversations/${conversationId}/active-run`,
      });
      assert.equal(activeRunSnap.status, 200);

      // Resume from saved streamCursor until runTerminal === true
      const postReloadDeltas = [];
      let finalEventText = null;
      const completeDeadline = Date.now() + 10_000;
      while (Date.now() < completeDeadline) {
        const batchRelay = await sendViaEncryptedRelay({
          method: "GET",
          path: `/runs/${streamRunId}/events/batch?afterSequence=${streamCursor}`,
        });
        assert.equal(batchRelay.status, 200);
        for (const item of batchRelay.json.items) {
          if (item.event.type === "text.delta") {
            postReloadDeltas.push(item.event.data.text);
          }
          if (item.event.type === "text.final") {
            finalEventText = item.event.data.text;
          }
        }
        streamCursor = batchRelay.json.nextSequence;
        if (batchRelay.json.runTerminal) break;
        await new Promise((r) => setTimeout(r, 15));
      }
      const combinedDeltas = [...preReloadDeltas, ...postReloadDeltas].join("");
      assert.ok(finalEventText && finalEventText.length > 0);
      assert.equal(combinedDeltas, finalEventText);
      assert.equal(
        modelStreamCalls,
        streamCallsBefore + 1,
        "provider must be invoked exactly once across mid-stream reload/reattach",
      );

      // Idempotent retry of the exact same operation via HPKE relay
      const retrySubmit = await sendViaEncryptedRelay({
        method: "POST",
        path: `/conversations/${conversationId}/messages`,
        headers: {
          "Idempotency-Key": "w05-e153-stream-reattach-run",
        },
        body: JSON.stringify({
          text: "ช่วยอธิบายการต่อสตรีมเดิมผ่าน HPKE Relay",
        }),
      });
      assert.equal(retrySubmit.status, 201);
      assert.equal(retrySubmit.json.replayed, true);
      assert.equal(retrySubmit.json.runId, streamRunId);
      assert.equal(
        modelStreamCalls,
        streamCallsBefore + 1,
        "idempotent retry must not invoke the model provider again",
      );

      // Verify zero duplicate rows in SQLite for streamRunId
      const msgCounts = localDatabase.db
        .prepare(
          `SELECT
             SUM(CASE WHEN role = 'user' THEN 1 ELSE 0 END) AS user_count,
             SUM(CASE WHEN role = 'assistant' THEN 1 ELSE 0 END) AS assistant_count
           FROM rev4_messages WHERE run_id = ?`,
        )
        .get(streamRunId);
      assert.deepEqual(msgCounts, { user_count: 1, assistant_count: 1 });

      // 4. Mid-Stream Cancellation via Encrypted HPKE Relay
      modelProvider.options.defaultResponse =
        "ข้อความยาวสำหรับทดสอบการกดปุ่มหยุดระหว่างสตรีมผ่าน HPKE Relay ".repeat(
          30,
        );
      modelProvider.options.tokenDelayMs = 60;
      const cancelSubmit = await sendViaEncryptedRelay({
        method: "POST",
        path: `/conversations/${conversationId}/messages`,
        headers: {
          "Idempotency-Key": "w05-e153-cancel-run",
        },
        body: JSON.stringify({ text: "ทดสอบกดหยุดระหว่างสตรีม" }),
      });
      assert.equal(cancelSubmit.status, 201);
      const cancelRunId = cancelSubmit.json.runId;

      let cancelCursor = 0;
      const cancelObserved = [];
      const cancelDeltaDeadline = Date.now() + 10_000;
      while (
        !cancelObserved.some((e) => e.type === "text.delta") &&
        Date.now() < cancelDeltaDeadline
      ) {
        const batchRelay = await sendViaEncryptedRelay({
          method: "GET",
          path: `/runs/${cancelRunId}/events/batch?afterSequence=${cancelCursor}`,
        });
        assert.equal(batchRelay.status, 200);
        cancelObserved.push(...batchRelay.json.items.map((i) => i.event));
        cancelCursor = batchRelay.json.nextSequence;
        if (!cancelObserved.some((e) => e.type === "text.delta")) {
          await new Promise((r) => setTimeout(r, 15));
        }
      }
      assert.ok(cancelObserved.some((e) => e.type === "text.delta"));

      const cancelRelay = await sendViaEncryptedRelay({
        method: "POST",
        path: `/runs/${cancelRunId}/cancel`,
      });
      assert.equal(cancelRelay.status, 201);
      assert.equal(cancelRelay.json.cancelled, true);

      let terminalCancelBatch = null;
      const cancelTermDeadline = Date.now() + 5_000;
      while (Date.now() < cancelTermDeadline) {
        const batchRelay = await sendViaEncryptedRelay({
          method: "GET",
          path: `/runs/${cancelRunId}/events/batch?afterSequence=${cancelCursor}`,
        });
        assert.equal(batchRelay.status, 200);
        cancelObserved.push(...batchRelay.json.items.map((i) => i.event));
        cancelCursor = batchRelay.json.nextSequence;
        if (batchRelay.json.runTerminal) {
          terminalCancelBatch = batchRelay.json;
          break;
        }
        await new Promise((r) => setTimeout(r, 15));
      }
      assert.ok(terminalCancelBatch?.runTerminal);
      assert.ok(
        cancelObserved.some(
          (e) => e.type === "run.state" && e.data.state === "cancelled",
        ),
      );
      assert.equal(
        cancelObserved.some((e) => e.type === "text.final"),
        false,
        "cancelled run must not emit text.final",
      );

      await new Promise((r) => setTimeout(r, 120));
      const postCancelBatch = await sendViaEncryptedRelay({
        method: "GET",
        path: `/runs/${cancelRunId}/events/batch?afterSequence=${cancelCursor}`,
      });
      assert.equal(postCancelBatch.status, 200);
      assert.deepEqual(postCancelBatch.json.items, []);

      // 5. Device Revocation blocks subsequent relay calls immediately
      sessions.revokeDeviceSessions(ownerId, deviceId);
      const afterRevokeRelay = await sendViaEncryptedRelay({
        method: "GET",
        path: `/conversations/${conversationId}/active-run`,
      });
      assert.equal(afterRevokeRelay.status, 401);
    } finally {
      await closeServer(gatewayServer);
      await app?.close();
      try {
        const dbInst = LocalDatabase.getInstance(databasePath);
        if (dbInst?.db?.open) dbInst.db.close();
      } catch {
        // Ignore cleanup errors
      }
      for (const [key, value] of originalEnvironment) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  },
);
