import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import test from "node:test";

// 1. Configure test local SQLite
const testDbDirectory = path.resolve(process.cwd(), ".cache", "test-dbs");
fs.mkdirSync(testDbDirectory, { recursive: true });
const testDbPath = path.join(
  testDbDirectory,
  `rev4-live-e2e-${process.pid}-${crypto.randomUUID()}.db`,
);
process.env.LOCAL_DB_PATH = testDbPath;
const grantKeys = crypto.generateKeyPairSync("ed25519");
process.env.REV4_GRANT_KEY_ID = "test-ed25519-v1";
process.env.REV4_GRANT_PRIVATE_KEY_PEM_B64 = Buffer.from(
  grantKeys.privateKey.export({ type: "pkcs8", format: "pem" }),
).toString("base64");
process.env.REV4_GRANT_PUBLIC_KEY_PEM_B64 = Buffer.from(
  grantKeys.publicKey.export({ type: "spki", format: "pem" }),
).toString("base64");

// 2. Import System modules
const { TasksRepository } =
  await import("../apps/api/dist/local-data/tasks.repository.js");
const { EventsRepository } =
  await import("../apps/api/dist/local-data/events.repository.js");
const { AgendaExecutor } =
  await import("../apps/api/dist/local-data/agenda-executor.js");
const { Rev4SystemPortController } =
  await import("../apps/api/dist/assistant-runtime/rev4-system-port.controller.js");
const { signRev4RunGrant } =
  await import("../apps/api/dist/assistant-runtime/rev4-grant-signature.js");

// 3. Import Gateway modules
const { createGatewayApp } =
  await import("../infra/home-ai-gateway/src/app.mjs");
const { loadConfig } = await import("../infra/home-ai-gateway/src/config.mjs");
const { HttpSystemPort } =
  await import("../infra/home-ai-gateway/src/rev4/http-system-port.mjs");
const { FakeModelProvider } =
  await import("../infra/home-ai-gateway/src/rev4/model-provider.mjs");
const { LiveModelProvider } =
  await import("../infra/home-ai-gateway/src/rev4/live-model-provider.mjs");

const testUserId = "10000000-0000-4000-8000-000000000001";
const gatewaySecret = "gateway-live-e2e-secret-key-999";

test("Rev4 Live E2E: Full loopback turn with SQLite tool execution and Live2D behavior", async () => {
  // 1. Seed database with today's real tasks & events
  const tasksRepo = new TasksRepository();
  const eventsRepo = new EventsRepository();
  const agendaExecutor = new AgendaExecutor(tasksRepo, eventsRepo);
  const systemPortController = new Rev4SystemPortController(agendaExecutor);

  tasksRepo.create(testUserId, {
    title: "ส่งเอกสารสรุปโครงการประจำสัปดาห์",
    priority: "high",
    due_date: "2026-10-10",
  });
  tasksRepo.create(testUserId, {
    title: "ตรวจทานโค้ด Pull Request Rev4",
    priority: "medium",
    due_date: "2026-10-10",
  });
  eventsRepo.create(testUserId, {
    title: "ประชุมสรุปงานกับทีมผู้บริหาร",
    start_at: "2026-10-10T14:00:00+07:00",
    end_at: "2026-10-10T15:00:00+07:00",
    location: "ห้องประชุมใหญ่ 1",
  });

  // 2. Start System loopback HTTP server
  const systemServer = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || "127.0.0.1"}`);
    if (
      req.method === "POST" &&
      url.pathname === "/internal/rev4/execute-tool"
    ) {
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", async () => {
        try {
          const parsed = JSON.parse(body);
          const result = await systemPortController.executeTool(parsed);
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(result));
        } catch (err) {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: err.message }));
        }
      });
      return;
    }

    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => systemServer.listen(0, "127.0.0.1", resolve));
  const systemPort = systemServer.address().port;
  const systemBaseUrl = `http://127.0.0.1:${systemPort}`;

  // 3. Start Gateway HTTP server connected to SystemPort
  const httpSystemPort = new HttpSystemPort({
    systemBaseUrl,
  });

  const gatewayConfig = loadConfig({
    GATEWAY_TOKEN: gatewaySecret,
    PORT: "0",
  });

  // Use model provider that simulates persona stream responding to the agenda
  const fakeModelProvider = new FakeModelProvider({
    tokens: [
      "สวัสดีค่ะ ",
      "วันนี้มีงานสำคัญ: ",
      "ส่งเอกสารสรุปโครงการประจำสัปดาห์ ",
      "และมีประชุมสรุปงานกับทีมผู้บริหาร เวลา 14:00 น. ค่ะ",
    ],
  });

  const { server: gatewayServer } = createGatewayApp(gatewayConfig, {
    systemPort: httpSystemPort,
    modelProvider: fakeModelProvider,
  });

  await new Promise((resolve) => gatewayServer.listen(0, "127.0.0.1", resolve));
  const gatewayPortNumber = gatewayServer.address().port;
  const gatewayBaseUrl = `http://127.0.0.1:${gatewayPortNumber}`;

  try {
    // 4. Client initiates run: "วันนี้มีงานอะไรบ้าง"
    const runId = crypto.randomUUID();
    const requestId = crypto.randomUUID();
    const conversationId = crypto.randomUUID();
    const messageId = crypto.randomUUID();
    const grantId = crypto.randomUUID();
    const now = new Date();
    const deadline = new Date(Date.now() + 60000);

    const coreInput = {
      contractVersion: "r4-ipc/0.2",
      runId,
      requestId,
      conversationId,
      messageId,
      epoch: 1,
      principal: {
        ownerId: testUserId,
        deviceId: "00000000-0000-4000-8000-000000000002",
      },
      input: {
        text: "วันนี้มีงานอะไรบ้าง",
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
      ownerId: testUserId,
      deviceId: "00000000-0000-4000-8000-000000000002",
      epoch: 1,
      tools: ["agenda.today.read"],
      serviceScopes: ["agenda.today.read"],
      toolBudget: 1,
      issuedAt: now.toISOString(),
      expiresAt: deadline.toISOString(),
      jti: crypto.randomUUID(),
    });

    const runRes = await fetch(`${gatewayBaseUrl}/internal/rev4/runs`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${gatewaySecret}`,
      },
      body: JSON.stringify({ coreInput, grant }),
    });

    assert.equal(runRes.status, 200);
    assert.ok(
      runRes.headers.get("content-type").includes("application/x-ndjson"),
    );

    const ndjsonText = await runRes.text();
    const lines = ndjsonText.trim().split("\n").filter(Boolean);
    const events = lines.map((l) => JSON.parse(l));

    // Verify ordering and structure
    assert.equal(events[0].type, "run.state");
    assert.equal(events[0].data.state, "accepted");
    assert.equal(events[1].data.state, "running");

    // Must have tool.proposal for get_today_agenda
    const toolProposalEvent = events.find((e) => e.type === "tool.proposal");
    assert.ok(toolProposalEvent);
    assert.equal(toolProposalEvent.data.executorKey, "agenda.today.read");

    // Must have text deltas and final text
    const textFinalEvent = events.find((e) => e.type === "text.final");
    assert.ok(textFinalEvent);
    assert.ok(
      textFinalEvent.data.text.includes("ส่งเอกสารสรุปโครงการประจำสัปดาห์"),
    );
    assert.ok(
      textFinalEvent.data.text.includes("ประชุมสรุปงานกับทีมผู้บริหาร"),
    );

    // Must have Live2D behavior intent
    const behaviorEvent = events.find((e) => e.type === "behavior.intent");
    assert.ok(behaviorEvent);
    assert.equal(typeof behaviorEvent.data.intent.speaking, "boolean");
    assert.ok(behaviorEvent.data.intent.target);

    // Terminal completed state
    assert.equal(events[events.length - 1].type, "run.state");
    assert.equal(events[events.length - 1].data.state, "completed");

    // Strictly monotonic seq 1..N
    for (let i = 0; i < events.length; i++) {
      assert.equal(events[i].seq, i + 1);
    }
  } finally {
    await new Promise((resolve) => gatewayServer.close(resolve));
    await new Promise((resolve) => systemServer.close(resolve));
  }
});

test("Rev4 Live E2E: Live Ollama Typhoon-8B + Qwen-4B integration check", async () => {
  // Test connection to local Ollama with live models
  try {
    const healthRes = await fetch("http://127.0.0.1:11434/api/version");
    if (!healthRes.ok) {
      console.log("Ollama not running, skipping live model turn test.");
      return;
    }
  } catch {
    console.log("Ollama not reachable, skipping live model turn test.");
    return;
  }

  const liveProvider = new LiveModelProvider({
    ollamaBaseUrl: "http://127.0.0.1:11434",
    personaModel: "scb10x/llama3.1-typhoon2-8b-instruct",
    plannerModel: "qwen3.5:4b",
    embeddingModel: "embeddinggemma:latest",
  });

  // Verify persona stream returns Thai text
  let streamedText = "";
  for await (const token of liveProvider.streamPersona([
    {
      role: "system",
      content: "คุณคือเลขาส่วนตัว AI พูดภาษาไทยอย่างสุภาพและกระชับ",
    },
    { role: "user", content: "สวัสดี สบายดีไหม" },
  ])) {
    streamedText += token;
  }

  assert.ok(streamedText.length > 0);
  console.log("Live Typhoon-8B stream output:", streamedText);
});
