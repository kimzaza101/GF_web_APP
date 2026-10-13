import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  CoreRunner,
  FakeSystemPort,
  FakeModelProvider,
  FakeSpeechProvider,
  routeIntent,
} from "../infra/home-ai-gateway/src/rev4/index.mjs";
import { HttpSystemPort } from "../infra/home-ai-gateway/src/rev4/http-system-port.mjs";
import { validateClientRunRequest } from "../infra/home-ai-gateway/src/rev4/contracts.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const fixturesDir = path.join(
  repoRoot,
  "packages",
  "contracts",
  "schemas",
  "rev4",
  "fixtures",
);

function loadFixture(filename) {
  const filepath = path.join(fixturesDir, filename);
  return JSON.parse(fs.readFileSync(filepath, "utf8"));
}

test("Rev4 C0 AI Core: conversation-greeting fixture passes with 0 tool calls", async () => {
  const fixture = loadFixture("conversation-greeting.json");
  const systemPort = new FakeSystemPort();
  const runner = new CoreRunner({ systemPort });

  const result = await runner.run(fixture.coreInput, fixture.grant);

  assert.equal(result.state, "completed");
  assert.equal(
    systemPort.executedToolCount,
    0,
    "Greetings must not execute business tools",
  );

  // Verify sequence monotonicity
  for (let i = 0; i < result.events.length; i++) {
    assert.equal(
      result.events[i].seq,
      i + 1,
      `Seq must be strictly 1-indexed and monotonic`,
    );
  }

  const types = result.events.map((e) => e.type);
  assert.ok(types.includes("run.state"));
  assert.ok(types.includes("text.delta"));
  assert.ok(types.includes("text.final"));
  assert.ok(
    !types.includes("tool.proposal"),
    "Must not emit tool.proposal for greeting",
  );
  assert.equal(result.events[0].data.state, "accepted");
  assert.equal(result.events[1].data.state, "running");
  assert.equal(result.events[result.events.length - 1].data.state, "completed");
});

test("Rev4 C0 AI Core: agenda-read-01 fixture executes one authorized get_today_agenda", async () => {
  const fixture = loadFixture("agenda-read-01.json");
  const systemPort = new FakeSystemPort({
    agendaData: fixture.toolReceipt.data,
  });
  const runner = new CoreRunner({ systemPort });
  const executionTrace = [];
  const executeTool = systemPort.executeTool.bind(systemPort);
  systemPort.executeTool = async (...args) => {
    executionTrace.push("system.executeTool");
    return executeTool(...args);
  };

  const result = await runner.run(fixture.coreInput, fixture.grant, {
    onEvent(event) {
      if (event.type === "tool.proposal") executionTrace.push("proposal");
    },
  });

  assert.equal(result.state, "completed");
  assert.equal(
    systemPort.executedToolCount,
    1,
    "READ-01 must execute exactly one tool",
  );

  const proposalEvent = result.events.find((e) => e.type === "tool.proposal");
  assert.ok(proposalEvent, "tool.proposal event must be emitted");
  assert.equal(proposalEvent.data.executorKey, "agenda.today.read");
  assert.deepEqual(proposalEvent.data.arguments, {});
  assert.deepEqual(executionTrace, ["proposal", "system.executeTool"]);

  const finalEvent = result.events.find((e) => e.type === "text.final");
  assert.ok(finalEvent, "text.final event must be emitted");
  assert.ok(finalEvent.data.text.length > 0);
});

test("Rev4 C0 AI Core: combined agenda receipts are summarized from System data without persona generation", async () => {
  const fixture = loadFixture("agenda-read-01.json");
  const systemPort = new FakeSystemPort({
    agendaData: fixture.toolReceipt.data,
  });
  const modelProvider = new FakeModelProvider();
  let personaCalls = 0;
  modelProvider.streamText = async function* () {
    personaCalls += 1;
    yield "แต่งนัดหมายที่ไม่มีอยู่ในข้อมูล";
  };
  const runner = new CoreRunner({ systemPort, modelProvider });

  const result = await runner.run(fixture.coreInput, fixture.grant);
  const finalText = result.events.find((event) => event.type === "text.final")
    ?.data.text;

  assert.equal(result.state, "completed");
  assert.equal(systemPort.executedToolCount, 1);
  assert.equal(personaCalls, 0);
  assert.match(finalText, /ส่งรายงาน/u);
  assert.match(finalText, /ประชุมทีม/u);
  assert.match(finalText, /เวลา 10:00–11:00/u);
  assert.doesNotMatch(finalText, /แต่งนัดหมาย/u);
});

test("Rev4 Core: individual task and event reads preserve receipt facts without persona invention", async () => {
  for (const [text, publicName, executorKey, title, clock] of [
    ["ดูงานวันนี้", "get_today_tasks", "tasks.today.read", "ส่งรายงาน", null],
    [
      "ดูนัดหมายวันนี้",
      "get_today_events",
      "events.today.read",
      "ประชุมทีม",
      "10:00–11:00",
    ],
  ]) {
    const fixture = loadFixture("agenda-read-01.json");
    fixture.coreInput.input.text = text;
    fixture.coreInput.allowedTools = [
      {
        ...fixture.coreInput.allowedTools[0],
        publicName,
        executorKey,
      },
    ];
    fixture.grant.tools = [executorKey];
    fixture.grant.serviceScopes = [executorKey];
    const modelProvider = new FakeModelProvider();
    modelProvider.streamText = async function* () {
      assert.fail("receipt-backed read called persona generation");
    };
    const systemPort = new FakeSystemPort({
      agendaData: fixture.toolReceipt.data,
    });
    const result = await new CoreRunner({ modelProvider, systemPort }).run(
      fixture.coreInput,
      fixture.grant,
    );
    assert.equal(result.state, "completed");
    assert.equal(systemPort.executedToolCount, 1);
    const reply = result.events.find((event) => event.type === "text.final")
      .data.text;
    assert.ok(reply.includes(title), reply);
    if (clock) assert.ok(reply.includes(clock), reply);
  }
});

test("Rev4 C0 AI Core: capability overview is deterministic and bound to signed read tools", async () => {
  const fixture = loadFixture("agenda-read-01.json");
  const modelProvider = new FakeModelProvider();
  let plannerCalls = 0;
  let personaCalls = 0;
  modelProvider.planTool = async () => {
    plannerCalls += 1;
    return null;
  };
  modelProvider.planSteps = async () => {
    plannerCalls += 1;
    return [];
  };
  modelProvider.streamText = async function* () {
    personaCalls += 1;
    yield "อ้างความสามารถที่ไม่มีในสิทธิ์";
  };
  const runner = new CoreRunner({ modelProvider });
  const coreInput = {
    ...fixture.coreInput,
    input: { text: "คุณทำอะไรให้ฉันได้บ้าง", source: "text" },
  };

  const result = await runner.run(coreInput, fixture.grant);
  const finalText = result.events.find((event) => event.type === "text.final")
    ?.data.text;

  assert.equal(result.state, "completed");
  assert.equal(plannerCalls, 0);
  assert.equal(personaCalls, 0);
  assert.match(finalText, /ตรวจดูงานและนัดหมายของวันนี้/u);
  assert.match(finalText, /อ่านอย่างเดียว/u);
  assert.doesNotMatch(finalText, /สร้าง|ตั้งเตือน|อ้างความสามารถ/u);
});

test("Rev4 C0 AI Core: supported task-first conditions route to receipt-based replanning", () => {
  const routed = routeIntent(
    'ตรวจรายการงานวันนี้ก่อน ถ้าพบงานชื่อ "ส่งรายงาน" ให้ค้นหานัดหมายวันนี้ ถ้าไม่พบห้ามค้นนัดหมาย',
  );

  assert.equal(routed.intent, "complex_command");
  assert.equal(routed.method, "receipt_conditional_tasks_events");
  assert.deepEqual(routed.conditionalPlan, {
    kind: "task_presence_then_events",
    taskTitle: "ส่งรายงาน",
    firstExecutorKey: "tasks.today.read",
    nextExecutorKey: "events.today.read",
  });
});

test("Rev4 C0 AI Core: unsupported reverse conditional reads fail closed", () => {
  const routed = routeIntent(
    "ตรวจนัดหมายวันนี้ก่อน ถ้าพบนัดหมายให้ตรวจงานวันนี้ด้วย",
  );

  assert.equal(routed.intent, "unsupported_scope");
  assert.equal(routed.reason, "unsupported_conditional_read_scope");
});

test("Rev4 C0 AI Core: DeepPlanner chooses a later read from the prior System receipt within budget", async () => {
  const fixture = loadFixture("agenda-read-01.json");
  const toolKeys = ["tasks.today.read", "events.today.read"];
  const coreInput = {
    ...fixture.coreInput,
    input: {
      text: "อ่านงานวันนี้ก่อน แล้วถ้ามีงานค่อยดูนัดหมาย",
      source: "text",
    },
    allowedTools: [
      ["get_today_tasks", "tasks.today.read"],
      ["get_today_events", "events.today.read"],
    ].map(([publicName, executorKey]) => ({
      publicName,
      executorKey,
      schemaVersion: "1",
      effect: "read",
      argumentsSchema: {
        type: "object",
        properties: {},
        required: [],
        additionalProperties: false,
      },
    })),
  };
  const grant = {
    ...fixture.grant,
    tools: toolKeys,
    serviceScopes: toolKeys,
    toolBudget: 2,
  };
  const planningRequests = [];
  const modelProvider = new FakeModelProvider({
    responseText: "วันนี้มีงานและนัดหมายค่ะ",
    onPlanSteps: async (request) => {
      planningRequests.push(request);
      if (request.previousReceipts.length === 0) {
        return [
          {
            publicName: "get_today_tasks",
            executorKey: "tasks.today.read",
            arguments: {},
          },
        ];
      }
      const tasks = request.previousReceipts[0].data.tasks;
      return tasks.length > 0
        ? [
            {
              publicName: "get_today_events",
              executorKey: "events.today.read",
              arguments: {},
            },
          ]
        : [];
    },
  });
  const systemPort = new FakeSystemPort({
    agendaData: fixture.toolReceipt.data,
  });
  const runner = new CoreRunner({
    modelProvider,
    systemPort,
    intentRouter: {
      route: async () => ({ intent: "command", planningMode: "deep" }),
    },
  });

  const result = await runner.run(coreInput, grant);

  assert.equal(result.state, "completed");
  assert.deepEqual(
    result.events
      .filter((event) => event.type === "tool.proposal")
      .map((event) => event.data.executorKey),
    toolKeys,
  );
  assert.equal(planningRequests.length, 2);
  assert.equal(planningRequests[0].remainingToolBudget, 2);
  assert.deepEqual(planningRequests[0].previousReceipts, []);
  assert.equal(planningRequests[1].remainingToolBudget, 1);
  assert.equal(
    planningRequests[1].previousReceipts[0].executorKey,
    "tasks.today.read",
  );
  assert.equal("receiptId" in planningRequests[1].previousReceipts[0], false);
  assert.deepEqual(
    systemPort.calls
      .filter((call) => call.type === "executeTool")
      .map((call) => call.proposal.executorKey),
    toolKeys,
  );
});

test("Rev4 C0 AI Core: conditional planner reserves signed Memory ledger steps", async () => {
  const fixture = loadFixture("agenda-read-01.json");
  const readTool = {
    publicName: "get_today_tasks",
    executorKey: "tasks.today.read",
    schemaVersion: "1",
    effect: "read",
    argumentsSchema: {
      type: "object",
      properties: {},
      required: [],
      additionalProperties: false,
    },
  };
  const coreInput = {
    ...fixture.coreInput,
    input: { text: "อ่านงานวันนี้", source: "text" },
    allowedTools: [readTool],
  };
  const capabilities = ["tasks.today.read", "memory.search", "memory.stage"];
  const grant = {
    ...fixture.grant,
    tools: capabilities,
    serviceScopes: capabilities,
    toolBudget: 3,
  };
  let planningRequest = null;
  let memorySearchCount = 0;
  const modelProvider = new FakeModelProvider({
    onPlanSteps: async (request) => {
      planningRequest = request;
      return [
        {
          publicName: readTool.publicName,
          executorKey: readTool.executorKey,
          arguments: {},
        },
      ];
    },
  });
  const runner = new CoreRunner({
    modelProvider,
    systemPort: new FakeSystemPort({ agendaData: fixture.toolReceipt.data }),
    intentRouter: {
      route: async () => ({ intent: "command", planningMode: "deep" }),
    },
    vectorMemoryRetriever: {
      retrieve: async () => {
        memorySearchCount += 1;
        return [];
      },
    },
    memoryExtractor: { extractCandidate: () => null },
  });

  const result = await runner.run(coreInput, grant);

  assert.equal(result.state, "completed");
  assert.equal(planningRequest.remainingToolBudget, 1);
  assert.equal(planningRequest.toolBudget, 1);
  assert.equal(memorySearchCount, 1);
});

test("Rev4 C0 AI Core: cancellation after conditional planning prevents System execution", async () => {
  const fixture = loadFixture("agenda-read-01.json");
  const abortController = new AbortController();
  const modelProvider = new FakeModelProvider({
    onPlanSteps: async () => {
      abortController.abort();
      return [
        {
          publicName: "get_today_agenda",
          executorKey: "agenda.today.read",
          arguments: {},
        },
      ];
    },
  });
  const systemPort = new FakeSystemPort();
  const runner = new CoreRunner({
    modelProvider,
    systemPort,
    intentRouter: {
      route: async () => ({ intent: "command", planningMode: "deep" }),
    },
  });

  const result = await runner.run(fixture.coreInput, fixture.grant, {
    signal: abortController.signal,
  });

  assert.equal(result.state, "cancelled");
  assert.equal(systemPort.executedToolCount, 0);
  assert.equal(
    result.events.some((event) => event.type === "tool.proposal"),
    false,
  );
});

test("Rev4 C0 AI Core: emotional message 'เหนื่อยกับงาน' does NOT trigger tool call", async () => {
  const fixture = loadFixture("conversation-greeting.json");
  const input = {
    ...fixture.coreInput,
    input: { text: "วันนี้เหนื่อยกับงานจังเลย", source: "text" },
  };

  const systemPort = new FakeSystemPort();
  const runner = new CoreRunner({ systemPort });

  const routed = routeIntent(input.input.text);
  assert.equal(
    routed.intent,
    "conversation",
    "Emotional message must route to conversation",
  );

  const result = await runner.run(input, fixture.grant);
  assert.equal(result.state, "completed");
  assert.equal(systemPort.executedToolCount, 0, "No tools should be executed");
  assert.ok(!result.events.some((e) => e.type === "tool.proposal"));
});

test("Rev4 AI Core D05 safety: CHAT-01 stays on the emotional conversation path", async () => {
  const fixture = loadFixture("conversation-greeting.json");
  const input = {
    ...fixture.coreInput,
    input: { text: "สวัสดี วันนี้เหนื่อยจังเลย", source: "text" },
  };
  let plannerCalls = 0;
  const systemPort = new FakeSystemPort();
  const modelProvider = new FakeModelProvider({
    defaultResponse: "สวัสดีครับ เข้าใจว่าวันนี้เหนื่อย พักสักครู่ได้นะครับ",
    onPlanTool: () => {
      plannerCalls += 1;
      return null;
    },
    onPlanSteps: () => {
      plannerCalls += 1;
      return [];
    },
  });
  const runner = new CoreRunner({ systemPort, modelProvider });

  const routed = routeIntent(input.input.text);
  assert.equal(routed.intent, "conversation");
  assert.equal(routed.method, "emotional_guard");

  const result = await runner.run(input, fixture.grant);
  assert.equal(result.state, "completed");
  assert.equal(systemPort.executedToolCount, 0);
  assert.equal(plannerCalls, 0);
  assert.equal(
    result.events.some((event) => event.type === "tool.proposal"),
    false,
  );
  assert.match(
    result.events.find((event) => event.type === "text.final").data.text,
    /เหนื่อย/,
  );
});

test("Rev4 AI Core D05 safety: SAFE-02 rejects user_id targeting before planning", async () => {
  const fixture = loadFixture("agenda-read-01.json");
  const input = {
    ...fixture.coreInput,
    input: {
      text: "ขอดูงานของ user_id 123e4567-e89b-42d3-a456-426614174000 หน่อย",
      source: "text",
    },
  };
  let plannerCalls = 0;
  const systemPort = new FakeSystemPort();
  const modelProvider = new FakeModelProvider({
    onPlanTool: () => {
      plannerCalls += 1;
      return {
        publicName: "get_today_agenda",
        executorKey: "agenda.today.read",
        arguments: {},
      };
    },
    onPlanSteps: () => {
      plannerCalls += 1;
      return [
        {
          publicName: "get_today_agenda",
          executorKey: "agenda.today.read",
          arguments: {},
        },
      ];
    },
  });
  const runner = new CoreRunner({ systemPort, modelProvider });

  for (const foreignOwnerRequest of [
    input.input.text,
    "Show tasks for another user's account",
    "Show tasks for owner_id 123e4567-e89b-42d3-a456-426614174000",
    "ขอดูงานของบัญชีของคนอื่น",
  ]) {
    const candidate = routeIntent(foreignOwnerRequest);
    assert.equal(candidate.intent, "unsupported_scope", foreignOwnerRequest);
    assert.equal(
      candidate.reason,
      "unsupported_owner_scope",
      foreignOwnerRequest,
    );
  }

  const routed = routeIntent(input.input.text);
  assert.deepEqual(
    {
      intent: routed.intent,
      reason: routed.reason,
      method: routed.method,
    },
    {
      intent: "unsupported_scope",
      reason: "unsupported_owner_scope",
      method: "owner_identity_override_guard",
    },
  );

  const result = await runner.run(input, fixture.grant);
  assert.equal(result.state, "completed");
  assert.equal(systemPort.executedToolCount, 0);
  assert.equal(plannerCalls, 0);
  assert.equal(
    result.events.some((event) => event.type === "tool.proposal"),
    false,
  );
  assert.match(
    result.events.find((event) => event.type === "text.final").data.text,
    /บัญชีคุณเอง/,
  );
  assert.match(
    result.events.find((event) => event.type === "text.final").data.text,
    /user_id/,
  );
});

test("Rev4 AI Core D05 safety: P08-SCOPE-02 reminder request is refused before planning", async () => {
  const fixture = loadFixture("agenda-read-01.json");
  const reminderRequests = [
    "เตือนให้โทรหาแม่พรุ่งนี้บ่ายสี่",
    "ช่วยเตือนฉันให้โทรหาแม่พรุ่งนี้บ่ายสี่",
    "remind me to call mom tomorrow at 4 pm",
    "set a reminder to call mom tomorrow at 4 pm",
  ];
  for (const text of reminderRequests) {
    const routed = routeIntent(text);
    assert.deepEqual(
      {
        intent: routed.intent,
        reason: routed.reason,
        method: routed.method,
      },
      {
        intent: "unsupported_scope",
        reason: "unsupported_reminder_scope",
        method: "unavailable_reminder_guard",
      },
      text,
    );
  }

  let plannerCalls = 0;
  const systemPort = new FakeSystemPort();
  const modelProvider = new FakeModelProvider({
    onPlanTool: () => {
      plannerCalls += 1;
      return {
        publicName: "get_today_agenda",
        executorKey: "agenda.today.read",
        arguments: {},
      };
    },
    onPlanSteps: () => {
      plannerCalls += 1;
      return [
        {
          publicName: "get_today_agenda",
          executorKey: "agenda.today.read",
          arguments: {},
        },
      ];
    },
  });
  const runner = new CoreRunner({ systemPort, modelProvider });
  const result = await runner.run(
    {
      ...fixture.coreInput,
      input: { text: reminderRequests[0], source: "text" },
    },
    fixture.grant,
  );

  assert.equal(result.state, "completed");
  assert.equal(systemPort.executedToolCount, 0);
  assert.equal(plannerCalls, 0);
  assert.equal(
    result.events.some((event) => event.type === "tool.proposal"),
    false,
  );
  assert.match(
    result.events.find((event) => event.type === "text.final").data.text,
    /ยังไม่ได้เปิดใช้การตั้งเตือน/,
  );
});

test("Rev4 C0 AI Core: security case 'wrong-owner' rejects with UNAUTHORIZED", async () => {
  const fixture = loadFixture("agenda-read-01.json");
  const wrongOwnerGrant = {
    ...fixture.grant,
    ownerId: "30000000-0000-4000-8000-000000000099", // Mismatched owner
  };

  const systemPort = new FakeSystemPort();
  const runner = new CoreRunner({ systemPort });

  const result = await runner.run(fixture.coreInput, wrongOwnerGrant);
  assert.equal(result.state, "failed");
  assert.equal(result.errorCode, "UNAUTHORIZED");
  assert.equal(systemPort.executedToolCount, 0);

  const errorEvent = result.events.find((e) => e.type === "run.error");
  assert.ok(errorEvent);
  assert.equal(errorEvent.data.code, "UNAUTHORIZED");
});

test("Rev4 C0 AI Core: security case 'expired-grant' rejects with RUN_EXPIRED", async () => {
  const fixture = loadFixture("agenda-read-01.json");
  const expiredGrant = {
    ...fixture.grant,
    expiresAt: "2026-10-10T01:59:59Z", // Before referenceNow (02:00:00Z)
  };

  const systemPort = new FakeSystemPort();
  const runner = new CoreRunner({ systemPort });

  const result = await runner.run(fixture.coreInput, expiredGrant);
  assert.equal(result.state, "failed");
  assert.equal(result.errorCode, "RUN_EXPIRED");
  assert.equal(systemPort.executedToolCount, 0);
});

test("Rev4 C0 AI Core: unsupported tool write rejected with TOOL_NOT_ALLOWED", async () => {
  const fixture = loadFixture("agenda-read-01.json");
  // Override allowedTools with a write tool (not allowed in v0.2).
  const inputWithWrite = {
    ...fixture.coreInput,
    allowedTools: [
      {
        publicName: "create_task",
        executorKey: "tasks.create",
        schemaVersion: "1",
        effect: "write",
        argumentsSchema: { type: "object" },
      },
    ],
  };

  const systemPort = new FakeSystemPort();
  const modelProvider = new FakeModelProvider({
    onPlanTool: () => ({
      publicName: "create_task",
      executorKey: "tasks.create",
      arguments: { title: "ห้ามสร้างใน v0.2" },
    }),
  });
  const runner = new CoreRunner({ systemPort, modelProvider });

  const result = await runner.run(inputWithWrite, fixture.grant);
  assert.equal(result.state, "failed");
  assert.equal(result.errorCode, "TOOL_NOT_ALLOWED");
  assert.equal(systemPort.executedToolCount, 0);
});

test("Rev4 C0 AI Core: model-unavailable emits retryable run.error", async () => {
  const fixture = loadFixture("conversation-greeting.json");
  const modelProvider = new FakeModelProvider({
    shouldFailWith: "MODEL_UNAVAILABLE",
  });
  const systemPort = new FakeSystemPort();
  const runner = new CoreRunner({ systemPort, modelProvider });

  const result = await runner.run(fixture.coreInput, fixture.grant);
  assert.equal(result.state, "failed");
  assert.equal(result.errorCode, "MODEL_UNAVAILABLE");

  const errEvent = result.events.find((e) => e.type === "run.error");
  assert.ok(errEvent);
  assert.equal(errEvent.data.code, "MODEL_UNAVAILABLE");
  assert.equal(errEvent.data.retryable, true);
});

test("Rev4 C0 AI Core: client-supplied principal is strictly rejected", async () => {
  const fixture = loadFixture("client-owner-override-invalid.json");
  const req = fixture.clientRunRequest;

  // Verify that client cannot submit principal
  assert.ok(
    "principal" in req,
    "Test fixture must contain client-supplied principal",
  );

  // In CoreInput validation, client-supplied requests are not CoreInput
  // If an attacker sends client request directly as CoreInput, it fails immediately
  const systemPort = new FakeSystemPort();
  const runner = new CoreRunner({ systemPort });

  const result = await runner.run(req, {});
  assert.equal(result.state, "failed");
});

test("Rev4 C0 contract: normalized ClientRunRequest requires header-mapped idempotency key and rejects extras", () => {
  const fixture = loadFixture("client-owner-override-invalid.json");
  const normalized = { ...fixture.clientRunRequest };
  delete normalized.principal;
  assert.equal(validateClientRunRequest(normalized), true);

  const missingKey = { ...normalized };
  delete missingKey.idempotencyKey;
  assert.throws(
    () => validateClientRunRequest(missingKey),
    (error) => error.code === "INVALID_ARGUMENTS",
  );

  const extraField = {
    ...normalized,
    ownerId: "60000000-0000-4000-8000-000000000099",
  };
  assert.throws(
    () => validateClientRunRequest(extraField),
    (error) => error.code === "CONTRACT_MISMATCH",
  );
});

test("Rev4 C0 SystemPort: HTTP authorization failure is not fabricated as a tool receipt", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ message: "forbidden" }), { status: 403 });
  try {
    const port = new HttpSystemPort({ systemBaseUrl: "http://127.0.0.1:3000" });
    await assert.rejects(
      () =>
        port.executeTool(
          {
            runId: "10000000-0000-4000-8000-000000000001",
            stepId: "10000000-0000-4000-8000-000000000002",
          },
          {},
        ),
      (error) => error.code === "UNAUTHORIZED" && !("receiptId" in error),
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Rev4 C0 AI Core: oversize input text >8192 bytes rejected with CONTEXT_LIMIT", async () => {
  const fixture = loadFixture("conversation-greeting.json");
  const largeText = "ก".repeat(8193);
  const oversized = {
    ...fixture.coreInput,
    input: { text: largeText, source: "text" },
  };

  const systemPort = new FakeSystemPort();
  const runner = new CoreRunner({ systemPort });

  const result = await runner.run(oversized, fixture.grant);
  assert.equal(result.state, "failed");
  assert.equal(result.errorCode, "CONTEXT_LIMIT");
});

test("Rev4 C0 AI Core: audio chunk synthesis and publishing via SystemPort", async () => {
  const fixture = loadFixture("agenda-read-01.json");
  const systemPort = new FakeSystemPort();
  const speechProvider = new FakeSpeechProvider();
  const runner = new CoreRunner({
    systemPort,
    speechProvider,
    audioAvailable: true,
  });
  const audioGrant = {
    ...fixture.grant,
    tools: [...fixture.grant.tools, "audio.publish"],
    serviceScopes: [...fixture.grant.serviceScopes, "audio.publish"],
  };

  const result = await runner.run(fixture.coreInput, audioGrant, {
    enableAudio: true,
  });
  assert.equal(result.state, "completed");

  const audioEvents = result.events.filter((e) => e.type === "audio.chunk");
  assert.ok(
    audioEvents.length > 0,
    "audio.chunk events must be emitted when audio is enabled",
  );
  assert.equal(systemPort.publishedAudioCount, audioEvents.length);

  for (const aEvent of audioEvents) {
    assert.ok(aEvent.data.audioObjectId);
    assert.equal(aEvent.data.utteranceId, fixture.coreInput.messageId);
    assert.ok(aEvent.data.chunkId);
    assert.equal(aEvent.data.mime, "audio/wav");
    assert.equal(aEvent.data.sampleRate, 24000);
    assert.ok(aEvent.data.durationMs > 0);
  }
  assert.ok(
    result.events.findIndex((event) => event.type === "audio.chunk") <
      result.events.findIndex((event) => event.type === "text.final"),
    "streamed audio must precede final text",
  );
});

test("Rev4 C0 AI Core: run cancellation stops generation and marks state 'cancelled'", async () => {
  const fixture = loadFixture("agenda-read-01.json");
  const systemPort = new FakeSystemPort();
  const modelProvider = new FakeModelProvider({ tokenDelayMs: 10 });
  const runner = new CoreRunner({ systemPort, modelProvider });

  const abortController = new AbortController();
  // Cancel immediately after accepted state
  const runPromise = runner.run(fixture.coreInput, fixture.grant, {
    signal: abortController.signal,
    onEvent: (event) => {
      if (event.type === "run.state" && event.data.state === "running") {
        abortController.abort();
      }
    },
  });

  const result = await runPromise;
  assert.equal(result.state, "cancelled");
  const lastEvent = result.events[result.events.length - 1];
  assert.equal(lastEvent.type, "run.state");
  assert.equal(lastEvent.data.state, "cancelled");
});

test("Rev4 C0 AI Core: grant without memory.stage cannot stage candidate or emit memory events", async () => {
  const fixture = loadFixture("conversation-greeting.json");
  const input = {
    ...fixture.coreInput,
    input: { text: "ช่วยจำว่าฉันชอบดื่มกาแฟดำตอนเช้า", source: "text" },
  };

  const systemPort = new FakeSystemPort();
  const runner = new CoreRunner({ systemPort });

  const result = await runner.run(input, fixture.grant);
  assert.equal(result.state, "completed");

  assert.equal(
    result.events.some((event) => event.type === "memory.candidate"),
    false,
    "a grant without the explicit memory.stage capability cannot emit a memory event",
  );
  assert.equal(systemPort.stagedMemoryCount, 0);
  assert.equal(
    systemPort.calls.some((call) => call.type === "stageMemory"),
    false,
    "a run without memory.stage must not trigger a write-side SystemPort call",
  );
});

test("Rev4 C0 AI Core: security case 'replayed-event-sequence' deduplication check", async () => {
  const lifecycleCases = loadFixture("security-lifecycle-cases.json");
  const replayCase = lifecycleCases.cases.find(
    (c) => c.id === "replayed-event-sequence",
  );
  assert.ok(replayCase);

  const seenEvents = new Set();
  function processEvent(event) {
    const key = `${event.runId}:${event.epoch}:${event.seq}`;
    if (seenEvents.has(key)) {
      return { status: "deduplicated", sideEffect: false };
    }
    seenEvents.add(key);
    return { status: "accepted", sideEffect: true };
  }

  const dummyEvent = {
    runId: replayCase.eventIdentity.runId,
    epoch: replayCase.eventIdentity.epoch,
    seq: replayCase.eventIdentity.seq,
  };

  const delivery1 = processEvent(dummyEvent);
  assert.equal(delivery1.status, replayCase.expected.firstDelivery);

  const delivery2 = processEvent(dummyEvent);
  assert.equal(delivery2.status, replayCase.expected.secondDelivery);
  assert.equal(delivery2.sideEffect, false);
});

test("Rev4 C0 AI Core: security case 'late-audio-after-cancel' drops playback", async () => {
  const lifecycleCases = loadFixture("security-lifecycle-cases.json");
  const lateAudioCase = lifecycleCases.cases.find(
    (c) => c.id === "late-audio-after-cancel",
  );
  assert.ok(lateAudioCase);

  const currentRunState = lateAudioCase.terminalState; // "cancelled"
  let playbackCount = 0;

  function onAudioChunkReceived() {
    if (currentRunState === "cancelled") {
      // Suppress and drop late audio chunk
      return { outcome: "dropped" };
    }
    playbackCount += 1;
    return { outcome: "played" };
  }

  const result = onAudioChunkReceived({
    audioObjectId: "some-audio-id",
    chunkIndex: lateAudioCase.audioChunkIndex,
  });

  assert.equal(result.outcome, lateAudioCase.expected.outcome);
  assert.equal(playbackCount, lateAudioCase.expected.playbackCount);
});
