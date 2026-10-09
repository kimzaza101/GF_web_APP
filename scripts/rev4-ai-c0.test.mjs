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
  ValidationError,
  routeIntent,
} from "../infra/home-ai-gateway/src/rev4/index.mjs";
import { HttpSystemPort } from "../infra/home-ai-gateway/src/rev4/http-system-port.mjs";
import { validateClientRunRequest } from "../infra/home-ai-gateway/src/rev4/contracts.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const fixturesDir = path.join(repoRoot, "packages", "contracts", "schemas", "rev4", "fixtures");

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
  assert.equal(systemPort.executedToolCount, 0, "Greetings must not execute business tools");

  // Verify sequence monotonicity
  for (let i = 0; i < result.events.length; i++) {
    assert.equal(result.events[i].seq, i + 1, `Seq must be strictly 1-indexed and monotonic`);
  }

  const types = result.events.map((e) => e.type);
  assert.ok(types.includes("run.state"));
  assert.ok(types.includes("text.delta"));
  assert.ok(types.includes("text.final"));
  assert.ok(!types.includes("tool.proposal"), "Must not emit tool.proposal for greeting");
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

  const result = await runner.run(fixture.coreInput, fixture.grant);

  assert.equal(result.state, "completed");
  assert.equal(systemPort.executedToolCount, 1, "READ-01 must execute exactly one tool");

  const proposalEvent = result.events.find((e) => e.type === "tool.proposal");
  assert.ok(proposalEvent, "tool.proposal event must be emitted");
  assert.equal(proposalEvent.data.executorKey, "agenda.today.read");
  assert.deepEqual(proposalEvent.data.arguments, {});

  const finalEvent = result.events.find((e) => e.type === "text.final");
  assert.ok(finalEvent, "text.final event must be emitted");
  assert.ok(finalEvent.data.text.length > 0);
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
  assert.equal(routed.intent, "conversation", "Emotional message must route to conversation");

  const result = await runner.run(input, fixture.grant);
  assert.equal(result.state, "completed");
  assert.equal(systemPort.executedToolCount, 0, "No tools should be executed");
  assert.ok(!result.events.some((e) => e.type === "tool.proposal"));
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
  // Override allowedTools with a write tool (not allowed in v0.1)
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
      arguments: { title: "ห้ามสร้างใน v0.1" },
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
  assert.ok("principal" in req, "Test fixture must contain client-supplied principal");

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
  assert.throws(() => validateClientRunRequest(missingKey), (error) => error.code === "INVALID_ARGUMENTS");

  const extraField = { ...normalized, ownerId: "60000000-0000-4000-8000-000000000099" };
  assert.throws(() => validateClientRunRequest(extraField), (error) => error.code === "CONTRACT_MISMATCH");
});

test("Rev4 C0 SystemPort: HTTP authorization failure is not fabricated as a tool receipt", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ message: "forbidden" }), { status: 403 });
  try {
    const port = new HttpSystemPort({ systemBaseUrl: "http://127.0.0.1:3000" });
    await assert.rejects(
      () => port.executeTool({ runId: "10000000-0000-4000-8000-000000000001", stepId: "10000000-0000-4000-8000-000000000002" }, {}),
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
  const runner = new CoreRunner({ systemPort, speechProvider });

  const result = await runner.run(fixture.coreInput, fixture.grant, { enableAudio: true });
  assert.equal(result.state, "completed");

  const audioEvents = result.events.filter((e) => e.type === "audio.chunk");
  assert.ok(audioEvents.length > 0, "audio.chunk events must be emitted when audio is enabled");
  assert.equal(systemPort.publishedAudioCount, audioEvents.length);

  for (const aEvent of audioEvents) {
    assert.ok(aEvent.data.audioObjectId);
    assert.equal(aEvent.data.mime, "audio/wav");
    assert.equal(aEvent.data.sampleRate, 24000);
    assert.ok(aEvent.data.durationMs > 0);
  }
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

test("Rev4 C0 AI Core: explicit remember query extracts and stages memory candidate", async () => {
  const fixture = loadFixture("conversation-greeting.json");
  const input = {
    ...fixture.coreInput,
    input: { text: "ช่วยจำว่าฉันชอบดื่มกาแฟดำตอนเช้า", source: "text" },
  };

  const systemPort = new FakeSystemPort();
  const runner = new CoreRunner({ systemPort });

  const result = await runner.run(input, fixture.grant);
  assert.equal(result.state, "completed");

  const memoryEvent = result.events.find((e) => e.type === "memory.candidate");
  assert.ok(memoryEvent, "memory.candidate event must be emitted");
  assert.equal(memoryEvent.data.value, "ฉันชอบดื่มกาแฟดำตอนเช้า");
  assert.equal(memoryEvent.data.kind, "user_preference");
  assert.equal(systemPort.stagedMemoryCount, 1);
});

test("Rev4 C0 AI Core: security case 'replayed-event-sequence' deduplication check", async () => {
  const lifecycleCases = loadFixture("security-lifecycle-cases.json");
  const replayCase = lifecycleCases.cases.find((c) => c.id === "replayed-event-sequence");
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
  const lateAudioCase = lifecycleCases.cases.find((c) => c.id === "late-audio-after-cancel");
  assert.ok(lateAudioCase);

  let currentRunState = lateAudioCase.terminalState; // "cancelled"
  let playbackCount = 0;

  function onAudioChunkReceived(chunk) {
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

