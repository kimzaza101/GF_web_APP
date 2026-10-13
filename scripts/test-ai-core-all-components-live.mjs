/**
 * Legacy Core component smoke with a synthetic SystemPort and live local models.
 * This is not the P08/Gateway-to-System acceptance runner.
 *
 * └── AI CORE
 *     ├── 1. Intent Router
 *     ├── 2. Memory embedding contract only (not retrieval)
 *     ├── 3. Tool Planner
 *     ├── 4. Context Composer
 *     ├── 5. Persona Engine
 *     └── 6. Behavior Planner
 */

import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { MEMORY_EMBEDDING_DIMENSIONS } from "../infra/home-ai-gateway/src/rev4/memory-embedding-profile.mjs";
import {
  assertLiveAiCoreContext,
  assertLiveAiCoreStartReserve,
} from "./live-ai-core-preflight.mjs";

// 1. Pin this full persona/planner/deep-planner runner to the selected 8K
// context and 10 GiB start reserve before creating files or contacting models.
process.env.LIVE_TEST_NUM_CTX ??= "8192";
const numCtx = Number(process.env.LIVE_TEST_NUM_CTX);
assertLiveAiCoreContext(numCtx);

let freeGpuMiB;
try {
  const output = execFileSync(
    "nvidia-smi",
    ["--query-gpu=memory.free", "--format=csv,noheader,nounits"],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  freeGpuMiB = Number(output.trim().split(/\r?\n/u)[0]);
} catch {
  throw new Error(
    "Could not read free GPU VRAM; live AI Core smoke was not started.",
  );
}
assertLiveAiCoreStartReserve({
  freeGpuMiB,
  freeHostBytes: os.freemem(),
});

if (!process.env.LOCAL_TTS_AUTH_TOKEN?.trim()) {
  throw new Error(
    "Set LOCAL_TTS_AUTH_TOKEN to run the local TTS component smoke.",
  );
}

// This runner only ever uses a disposable DB, never .local-data.
const testDbRoot = path.resolve(process.cwd(), ".cache", "test-dbs");
const testDbDirectory = path.join(
  testDbRoot,
  `legacy-ai-core-${process.pid}-${crypto.randomUUID()}`,
);
fs.mkdirSync(testDbDirectory, { recursive: true });
const testDbPath = path.join(testDbDirectory, "system.sqlite");
process.env.LOCAL_DB_PATH = testDbPath;
process.env.LOCAL_DB_KEY_PATH = path.join(testDbDirectory, "test-key.dpapi");
process.env.LOCAL_DB_ENCRYPTION_REQUIRED = "false";
delete process.env.LOCAL_DB_KEY_HEX;
const grantKeys = crypto.generateKeyPairSync("ed25519");
process.env.REV4_GRANT_KEY_ID = "test-ed25519-v1";
process.env.REV4_GRANT_PRIVATE_KEY_PEM_B64 = Buffer.from(
  grantKeys.privateKey.export({ type: "pkcs8", format: "pem" }),
).toString("base64");
process.env.REV4_GRANT_PUBLIC_KEY_PEM_B64 = Buffer.from(
  grantKeys.publicKey.export({ type: "spki", format: "pem" }),
).toString("base64");

// 2. Import System modules
const { LocalDatabase } =
  await import("../apps/api/dist/local-data/database.js");
process.once("exit", () => {
  try {
    LocalDatabase?.getInstance().db.close();
  } catch {}
  const relativeDirectory = path.relative(testDbRoot, testDbDirectory);
  if (
    relativeDirectory.startsWith("legacy-ai-core-") &&
    !relativeDirectory.includes(path.sep)
  ) {
    try {
      fs.rmSync(testDbDirectory, { recursive: true, force: true });
    } catch {}
  }
});

const { TasksRepository } =
  await import("../apps/api/dist/local-data/tasks.repository.js");
const { EventsRepository } =
  await import("../apps/api/dist/local-data/events.repository.js");
const { AgendaExecutor } =
  await import("../apps/api/dist/local-data/agenda-executor.js");
const { AudioCacheService } =
  await import("../apps/api/dist/assistant-runtime/audio-cache.service.js");
const { Rev4SystemPortController } =
  await import("../apps/api/dist/assistant-runtime/rev4-system-port.controller.js");
const { signRev4RunGrant } =
  await import("../apps/api/dist/assistant-runtime/rev4-grant-signature.js");

// 3. Import AI Core modules
const { CoreRunner, LiveModelProvider, LiveSpeechProvider, HttpSystemPort } =
  await import("../infra/home-ai-gateway/src/rev4/index.mjs");

console.log("\n=======================================================");
console.log("Starting legacy AI Core component smoke (synthetic SystemPort)");
console.log("Not P08 or live Gateway-to-System acceptance evidence");
console.log("=======================================================\n");

// A. Seed Local SQLite with Real Tasks & Events
const tasksRepo = new TasksRepository();
const eventsRepo = new EventsRepository();
const agendaExecutor = new AgendaExecutor(tasksRepo, eventsRepo);
const audioCache = new AudioCacheService();
const systemPortController = new Rev4SystemPortController(
  agendaExecutor,
  audioCache,
);

const testOwnerId = "10000000-0000-4000-8000-000000000001";
const testDeviceId = "00000000-0000-4000-8000-000000000002";

tasksRepo.create(testOwnerId, {
  title: "ส่งเอกสารงบประมาณไตรมาส 4",
  priority: "high",
  due_date: "2026-10-10",
});
tasksRepo.create(testOwnerId, {
  title: "ทดสอบโมเดล Typhoon และ Live2D",
  priority: "medium",
  due_date: "2026-10-10",
});
eventsRepo.create(testOwnerId, {
  title: "ประชุมทีมพัฒนา AI Secretary",
  start_at: "2026-10-10T13:30:00+07:00",
  end_at: "2026-10-10T14:30:00+07:00",
  location: "ห้องประชุมออนไลน์",
});

// B. Start Local SystemPort HTTP Loopback Server
const systemServer = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "127.0.0.1"}`);
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", async () => {
    try {
      const parsed = body ? JSON.parse(body) : {};
      if (url.pathname === "/internal/rev4/execute-tool") {
        const result = await systemPortController.executeTool(parsed);
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify(result));
      }
      if (url.pathname === "/internal/rev4/search-context") {
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ candidates: [] }));
      }
      if (url.pathname === "/internal/rev4/stage-memory") {
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ status: "staged" }));
      }
      if (url.pathname === "/internal/rev4/publish-audio") {
        const audioBuf = Buffer.from(parsed.audioBase64, "base64");
        const audioObjectId = audioCache.store(audioBuf, parsed.metadata);
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ audioObjectId }));
      }
      res.writeHead(404);
      res.end();
    } catch (e) {
      console.error("LOOPBACK ERROR:", e);
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: e.message, stack: e.stack }));
    }
  });
});

await new Promise((resolve) => systemServer.listen(0, "127.0.0.1", resolve));
const systemPort = systemServer.address().port;
const systemBaseUrl = `http://127.0.0.1:${systemPort}`;
console.log(`[SystemPort] Loopback server listening on ${systemBaseUrl}`);

// C. Initialize Live Model Provider with Ollama Models
const liveModelProvider = new LiveModelProvider({
  ollamaBaseUrl:
    process.env.LIVE_TEST_OLLAMA_BASE_URL || "http://127.0.0.1:11435",
  personaModel: "scb10x/llama3.1-typhoon2-8b-instruct",
  plannerModel: "qwen3.5:4b",
  deepModel: "qwen3.5:9b",
  embeddingModel:
    process.env.LIVE_TEST_EMBEDDING_MODEL || "embeddinggemma:latest",
  numCtx,
});

const httpSystemPort = new HttpSystemPort({
  systemBaseUrl,
});

const liveSpeechProvider = new LiveSpeechProvider({
  ttsBaseUrl: process.env.LIVE_TEST_TTS_BASE_URL || "http://127.0.0.1:8090",
});

// D. Instantiate Full AI Core Runner with Live Models, Live SystemPort, and Live TTS
const coreRunner = new CoreRunner({
  modelProvider: liveModelProvider,
  systemPort: httpSystemPort,
  speechProvider: liveSpeechProvider,
  audioAvailable: true,
});

console.log(
  "\n--- [1] TESTING COMPONENT: Intent Router (Rules + Small LLM Hybrid) ---",
);
const userQuery = "วันนี้มีงานอะไรบ้าง ช่วยดูให้หน่อย";
const routed = await coreRunner.intentRouter.route(userQuery);
console.log(`Rule classification for "${userQuery}":`, routed);
assert.equal(
  routed.intent,
  "command",
  "Intent Router must classify as command",
);
assert.equal(
  routed.method,
  "tasks_today_pattern",
  "High-confidence agenda requests must use deterministic rules",
);

const ambiguousQuery = "มีประชุมช่วงบ่ายหรือเปล่า";
const ambiguousRouted = await coreRunner.intentRouter.route(ambiguousQuery);
console.log(
  `Small-model classification for "${ambiguousQuery}":`,
  ambiguousRouted,
);
assert.equal(
  ambiguousRouted.method,
  "small_model_router",
  "Ambiguous input must be classified by the small model",
);
assert.ok(
  ["conversation", "command", "complex_command"].includes(
    ambiguousRouted.intent,
  ),
  "Small-model output must map to a supported Core route",
);

const socialQuery = "สวัสดีตอนเช้า เป็นยังไงบ้าง";
const socialRouted = await coreRunner.intentRouter.route(socialQuery);
console.log(`Rule classification for "${socialQuery}":`, socialRouted);
assert.equal(
  socialRouted.intent,
  "conversation",
  "Social greeting must classify as conversation",
);
assert.equal(
  socialRouted.method,
  "greeting",
  "A high-confidence greeting must use deterministic rules",
);

const emotionalQuery = "วันนี้เหนื่อยกับงานจังเลย";
const emotionalRouted = await coreRunner.intentRouter.route(emotionalQuery);
console.log(
  `Guardrail classification for "${emotionalQuery}":`,
  emotionalRouted,
);
assert.equal(
  emotionalRouted.intent,
  "conversation",
  "Emotional query must be guarded as conversation",
);
assert.equal(
  emotionalRouted.method,
  "emotional_guard",
  "Emotional query must be blocked by emotional_guard",
);

console.log(
  "\n--- [2] TESTING COMPONENT: Memory Embedding Contract (not retrieval) ---",
);
const memoryEmbedding = await liveModelProvider.embed({ text: userQuery });
console.log(
  `Embedding dimensions from embeddinggemma: ${memoryEmbedding.length} dims`,
);
assert.equal(
  memoryEmbedding.length,
  MEMORY_EMBEDDING_DIMENSIONS,
  `Embedding model must return ${MEMORY_EMBEDDING_DIMENSIONS} dimensions`,
);

console.log(
  "\n--- [3] TESTING RUNNER: Orchestrating All 6 Components In One Live Turn ---",
);
const runId = crypto.randomUUID();
const requestId = crypto.randomUUID();
const conversationId = crypto.randomUUID();
const messageId = crypto.randomUUID();
const grantId = crypto.randomUUID();
const now = new Date();
const deadline = new Date(Date.now() + 600000);

const coreInput = {
  contractVersion: "r4-ipc/0.2",
  runId,
  requestId,
  conversationId,
  messageId,
  epoch: 1,
  principal: {
    ownerId: testOwnerId,
    deviceId: testDeviceId,
  },
  input: {
    text: userQuery,
    source: "text",
  },
  referenceNow: now.toISOString(),
  timezone: "Asia/Bangkok",
  locale: "th-TH",
  deadlineAt: deadline.toISOString(),
  grantId,
  allowedTools: [
    {
      publicName: "get_today_agenda",
      executorKey: "agenda.today.read",
      schemaVersion: "1",
      effect: "read",
      argumentsSchema: {
        type: "object",
        properties: {},
        required: [],
        additionalProperties: false,
      },
    },
  ],
  history: [],
  personaKey: "default",
};

const grant = signRev4RunGrant({
  contractVersion: "r4-ipc/0.2",
  issuer: "rev4-system",
  audience: "rev4-ai-core",
  runId,
  requestId,
  ownerId: testOwnerId,
  deviceId: testDeviceId,
  epoch: 1,
  tools: ["agenda.today.read", "audio.publish"],
  serviceScopes: ["agenda.today.read", "audio.publish"],
  toolBudget: 2,
  issuedAt: now.toISOString(),
  expiresAt: deadline.toISOString(),
  jti: crypto.randomUUID(),
});

const capturedEvents = [];
const startMs = Date.now();

console.log(
  "Streaming live response from scb10x/llama3.1-typhoon2-8b-instruct (with live TTS & Live2D)...",
);
const result = await coreRunner.run(coreInput, grant, {
  enableAudio: true, // <-- ENABLE LIVE TTS SYNTHESIS!
  onEvent: (event) => {
    capturedEvents.push(event);
    if (event.type === "text.delta") {
      process.stdout.write(event.data.text);
    } else if (event.type === "behavior.intent") {
      console.log(
        `\n[Live2D Behavior] Emotion: ${event.data.intent.primaryEmotion}, Motion: ${event.data.intent.motion}, Speaking: ${event.data.intent.speaking}`,
      );
    } else if (event.type === "audio.chunk") {
      console.log(
        `\n[TTS AudioChunk] Received chunk #${event.data.chunkIndex}: id=${event.data.audioObjectId}, duration=${event.data.durationMs}ms`,
      );
    }
  },
});

const elapsedMs = Date.now() - startMs;
console.log(
  `\n\nTurn completed in ${elapsedMs}ms with final state: ${result.state}`,
);
if (result.state !== "completed") {
  console.error("RUN FAILED ERROR:", result.error || result.errorCode);
  console.error("Captured events:", JSON.stringify(capturedEvents, null, 2));
}

// E. Verify All Components Executed Concurrently in this Turn:
console.log("\n=======================================================");
console.log("🔎 VERIFYING INTEGRATION OF ALL COMPONENTS (INCLUDING TTS):");
console.log("=======================================================");

// 1. Intent Router verification
console.log(
  "✔ 1. Intent Router: Successfully classified command without leaking emotional guards",
);

// 2. Memory embedding contract verification
console.log(
  "✔ 2. Memory embedding model returned the expected vector dimension. This smoke does not test Memory retrieval.",
);

// 3. Tool Planner verification
const toolProposalEvent = capturedEvents.find(
  (e) => e.type === "tool.proposal",
);
assert.ok(
  toolProposalEvent,
  "Tool Planner must emit tool.proposal for get_today_agenda",
);
console.log(
  "✔ 3. Tool Planner: Successfully evaluated and proposed:",
  toolProposalEvent.data.executorKey,
);

// 4. Context Composer verification
assert.ok(
  result.fullText.length > 0,
  "Context Composer must feed composed context to LLM",
);
console.log(
  "✔ 4. Context Composer: Composed the synthetic agenda receipt with Thai instructions",
);

// 5. Persona Engine verification
const textFinalEvent = capturedEvents.find((e) => e.type === "text.final");
assert.ok(textFinalEvent, "Persona Engine must emit text.final");
console.log(
  "✔ 5. Persona Engine (Typhoon-8B): Generated full plain-text response:",
);
console.log(`   "${textFinalEvent.data.text}"`);

// 6. Behavior Planner verification
const behaviorEvents = capturedEvents.filter(
  (e) => e.type === "behavior.intent",
);
assert.ok(
  behaviorEvents.length > 0,
  "Behavior Planner must produce at least 1 behavior.intent event",
);
console.log(
  `✔ 6. Behavior Planner: Generated ${behaviorEvents.length} Live2D synchronized motion frames!`,
);
console.log(
  "   First Behavior Frame Target:",
  behaviorEvents[0].data.intent.target,
);

// 7. TTS Speech Pipeline verification
const audioChunkEvents = capturedEvents.filter((e) => e.type === "audio.chunk");
assert.ok(
  audioChunkEvents.length > 0,
  "TTS pipeline must produce at least 1 audio.chunk event",
);
console.log(
  `✔ 7. TTS Speech Pipeline: Synthesized and published ${audioChunkEvents.length} audio chunks!`,
);
const firstAudio = audioCache.get(audioChunkEvents[0].data.audioObjectId);
assert.ok(
  firstAudio,
  "Published audio chunk must be retrievable from AudioCache",
);
assert.equal(firstAudio.mime, "audio/wav");
assert.ok(
  firstAudio.bytes.length > 44,
  "Audio WAV bytes must have valid length",
);
console.log(
  `   First Audio Chunk Verified: ${firstAudio.bytes.length} bytes, MIME: ${firstAudio.mime}, duration: ${audioChunkEvents[0].data.durationMs}ms`,
);

assert.equal(result.state, "completed", "Run must complete successfully");

console.log("\n=======================================================");
console.log("Legacy Core component smoke passed with synthetic SystemPort.");
console.log("This does not pass P08 or prove live SystemPort authorization.");
console.log("=======================================================\n");

await new Promise((resolve) => systemServer.close(resolve));
process.exit(0);
