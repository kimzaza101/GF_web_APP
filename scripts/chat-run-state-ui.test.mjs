import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { Rev4CoreEventSchema } from "@secretary/contracts";

const sourcePath = path.resolve("apps/client/src/app/pages/chat.page.ts");
const sourceUrl = pathToFileURL(sourcePath).href;
const injectionKey = Symbol.for("w05-chat-run-state-test-injections");
const moduleUrl = (source) =>
  `data:text/javascript,${encodeURIComponent(source)}`;
const chatApiMockSource = `
  export class ChatApiService {}
  export class ChatSubmissionRejectedError extends Error {}
`;
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === sourceUrl) {
      const mocks = {
        "@angular/core": `
          export const Component = metadata => value => {
            value.componentMetadata = metadata;
            return value;
          };
          export const ViewChild = () => () => undefined;
          export class ElementRef {}
          export function signal(initial) {
            let value = initial;
            const result = () => value;
            result.set = next => { value = next; };
            result.update = update => { value = update(value); };
            return result;
          }
          export function inject(token) {
            return globalThis[Symbol.for('w05-chat-run-state-test-injections')][
              typeof token === 'symbol' ? Symbol.keyFor(token) : token.name
            ];
          }
        `,
        "@angular/forms": "export class FormsModule {}",
        "@ionic/angular": [
          "IonButton",
          "IonContent",
          "IonHeader",
          "IonNote",
          "IonSelect",
          "IonSelectOption",
          "IonSpinner",
          "IonTitle",
          "IonToolbar",
        ]
          .map((name) => `export class ${name} {}`)
          .join("\n"),
        "../core/chat-api.service": chatApiMockSource,
        "../core/task-api.service": "export class TaskApiService {}",
        "../core/event-api.service": "export class EventApiService {}",
        "../core/note-api.service": "export class NoteApiService {}",
        "../character/behavior/behavior-planner.service":
          "export class BehaviorPlannerService {}",
        "../character/character-stage.component":
          "export class CharacterStageComponent {}",
        "../ui/sparks-icon.component": "export class SparksIconComponent {}",
        "../ui/sparks-illustration.component":
          "export class SparksIllustrationComponent {}",
        "../ui/mobile-viewport.service":
          "export class MobileViewportService {}",
        "../audio/audio-queue.service": "export class AudioQueueService {}",
        "../core/runtime-config":
          "export const RUNTIME_CONFIG = Symbol.for('RuntimeConfig');",
      };
      if (mocks[specifier]) {
        return { url: moduleUrl(mocks[specifier]), shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === sourceUrl) {
      const source = ts.transpileModule(fs.readFileSync(sourcePath, "utf8"), {
        compilerOptions: {
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.ESNext,
          experimentalDecorators: true,
        },
      }).outputText;
      return { format: "module", source, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});
const { ChatPageComponent } = await import(sourceUrl);
const { ChatSubmissionRejectedError } = await import(
  moduleUrl(chatApiMockSource)
);
hooks.deregister();

for (const state of [
  { shiftKey: true },
  { isComposing: true },
  { keyCode: 229 },
]) {
  test(`Chat composer preserves newline/IME input ${JSON.stringify(state)}`, (t) => {
    const { page } = fixture(t);
    let sent = false;
    page.handleSend = () => {
      sent = true;
    };
    page.onEnter({
      ...state,
      preventDefault: () => assert.fail("must preserve input"),
    });
    assert.equal(sent, false);
  });
}

test("Mobile Chat Enter inserts a newline and leaves sending to the button", (t) => {
  const { page } = fixture(t);
  page.viewport.mobile = () => true;
  page.handleSend = () => assert.fail("mobile Enter must not submit");
  page.onEnter({ preventDefault: () => assert.fail("must preserve newline") });
});

test("Chat composer sends on Enter after composition finishes", (t) => {
  const { page } = fixture(t);
  let sent = 0;
  let prevented = 0;
  page.handleSend = () => {
    sent += 1;
  };
  page.onEnter({
    preventDefault: () => {
      prevented += 1;
    },
  });
  assert.equal(sent, 1);
  assert.equal(prevented, 1);
});

function fixture(t, { sendState = "accepted" } = {}) {
  const runId = crypto.randomUUID();
  const conversation = {
    id: crypto.randomUUID(),
    title: "Synthetic run status fixture",
    createdAt: "2026-10-14T00:00:00.000Z",
    updatedAt: "2026-10-14T00:00:00.000Z",
  };
  const streams = [];
  const replayCalls = [];
  const sendCalls = [];
  const deletedAudioIds = [];
  const enqueuedAudio = [];
  let audioInterruptions = 0;
  const runtimeConfig = { systemAudioEnabled: false };
  const api = {
    sendMessage: async (...args) => {
      sendCalls.push(args);
      return {
        runId,
        messageId: crypto.randomUUID(),
        state: sendState,
        replayed: false,
      };
    },
    getActiveRun: async () => null,
    getRunStatus: async (id, conversationId) => ({
      id,
      conversationId,
      state: "completed",
    }),
    listMessages: async () => [],
    listWriteConfirmations: async () => [],
    createConversation: async () => ({
      ...conversation,
      id: crypto.randomUUID(),
    }),
    replayRunEventsThrough: async (...args) => replayCalls.push(args),
    cancelRun: async () => ({ cancelled: true }),
    deleteAudio: async (audioObjectId) => deletedAudioIds.push(audioObjectId),
    streamEvents: (id, onEvent, onComplete, onError, initialSequence) => {
      const stream = {
        runId: id,
        onEvent,
        onComplete,
        onError,
        initialSequence,
        stops: 0,
      };
      streams.push(stream);
      return () => {
        stream.stops += 1;
      };
    },
  };
  globalThis[injectionKey] = {
    ChatApiService: api,
    MobileViewportService: { mobile: () => false },
    BehaviorPlannerService: { setState: () => undefined },
    RuntimeConfig: runtimeConfig,
    AudioQueueService: {
      state: () => "idle",
      interrupt: () => {
        audioInterruptions += 1;
      },
      enqueue: (item) => enqueuedAudio.push(item),
    },
  };
  t.after(() => delete globalThis[injectionKey]);
  const page = new ChatPageComponent();
  page.activeConversation.set(conversation);
  page.conversations.set([conversation]);
  // DOM scrolling is outside these isolated state-method fixtures.
  page.scrollToBottom = () => undefined;
  return {
    page,
    api,
    runId,
    conversation,
    streams,
    replayCalls,
    sendCalls,
    deletedAudioIds,
    enqueuedAudio,
    runtimeConfig,
    get audioInterruptions() {
      return audioInterruptions;
    },
  };
}

function event(runId, type, data, seq = 1) {
  return Rev4CoreEventSchema.parse({
    contractVersion: "r4-ipc/0.2",
    runId,
    epoch: 1,
    seq,
    timestamp: "2026-10-14T00:00:00.000Z",
    type,
    data,
  });
}

async function submit(value) {
  value.page.inputText = "ทดสอบสถานะ";
  await value.page.handleSend();
  return value.streams.at(-1);
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((accept, fail) => {
    resolve = accept;
    reject = fail;
  });
  return { promise, resolve, reject };
}

test("accepted first message updates a blank conversation title without a reload", async (t) => {
  const value = fixture(t);
  value.conversation.title = "";
  value.page.inputText = "  ชื่อจากข้อความแรก " + "ท".repeat(90);
  const expected = value.page.inputText.trim().slice(0, 80);
  await value.page.handleSend();
  assert.equal(value.page.activeConversation().title, expected);
  assert.equal(value.page.conversations()[0].title, expected);
});
test("pending and failed first submissions do not invent a conversation title", async (t) => {
  const value = fixture(t);
  value.conversation.title = "";
  const acceptance = deferred();
  value.api.sendMessage = () => acceptance.promise;
  value.page.inputText = "ยังไม่รับข้อความ";
  const pending = value.page.handleSend();
  await Promise.resolve();
  assert.equal(value.page.activeConversation().title, "");
  acceptance.reject(new Error("offline"));
  await pending;
  assert.equal(value.page.activeConversation().title, "");
});
test("accepted messages retain a conversation's existing title", async (t) => {
  const value = fixture(t);
  const title = value.conversation.title;
  await submit(value);
  assert.equal(value.page.activeConversation().title, title);
});

function writeProposal(conversationId) {
  return {
    confirmationId: crypto.randomUUID(),
    conversationId,
    runId: crypto.randomUUID(),
    stepId: crypto.randomUUID(),
    toolName: "tasks.create",
    status: "pending",
    summary: "Controlled task proposal",
    arguments: { title: "Controlled task" },
    actionHash: "a".repeat(64),
    expiresAt: "2026-10-18T00:05:00.000Z",
    createdAt: "2026-10-18T00:00:00.000Z",
    updatedAt: "2026-10-18T00:00:00.000Z",
    decidedAt: null,
    resultEntityId: null,
    errorCode: null,
  };
}

const labels = {
  accepted: "รอประมวลผล",
  running: "กำลังประมวลผล",
  completed: "ประมวลผลเสร็จแล้ว",
  failed: "ประมวลผลไม่สำเร็จ",
  cancelled: "หยุดการตอบแล้ว",
};

test("run status uses fixed Thai labels in an accessible status note", (t) => {
  const { page } = fixture(t);
  assert.equal(page.runStateLabel, null);
  for (const [state, label] of Object.entries(labels)) {
    page.runState.set(state);
    assert.equal(page.runStateLabel, label);
  }
  assert.match(
    ChatPageComponent.componentMetadata.template,
    /class="run-status" role="status"[\s\S]*?สถานะล่าสุด: \{\{ runStateLabel \}\}/u,
  );
});

test("the stop button reserves its mobile tap target while the run is idle", () => {
  const template = ChatPageComponent.componentMetadata.template;
  const styles = ChatPageComponent.componentMetadata.styles.join("\n");
  const inputBarStart = template.indexOf("<!-- Input Bar -->");
  const stopButtonStart = template.indexOf(
    'class="send-button run-cancel-button"',
    inputBarStart,
  );
  assert.notEqual(inputBarStart, -1);
  assert.notEqual(stopButtonStart, -1);
  assert.doesNotMatch(
    template.slice(inputBarStart, stopButtonStart),
    /@if\s*\(isStreaming\(\)\)/u,
  );
  assert.match(
    template.slice(stopButtonStart),
    /\[class\.run-cancel-button-idle\]="!isStreaming\(\)"[\s\S]*?\[disabled\]="!isStreaming\(\) \|\| cancelling\(\) \|\| !activeRunId\(\)"[\s\S]*?\[attr\.aria-hidden\]="!isStreaming\(\)"[\s\S]*?\[attr\.tabindex\]="isStreaming\(\) \? 0 : -1"[\s\S]*?<\/ion-button>/u,
  );
  assert.match(
    styles,
    /\.run-cancel-button-idle\s*\{\s*visibility:\s*hidden;\s*pointer-events:\s*none;/u,
  );
});

for (const state of Object.keys(labels)) {
  test(`submit displays actual System ${state} metadata`, async (t) => {
    const value = fixture(t, { sendState: state });
    await submit(value);
    assert.equal(value.page.runState(), state);
    assert.equal(value.page.runStateLabel, labels[state]);
    assert.equal(value.page.activeRunId(), value.runId);
  });
}

test("an in-flight submit does not invent a run state and an ambiguous failure remains retryable", async (t) => {
  const value = fixture(t);
  const pending = deferred();
  value.api.sendMessage = () => pending.promise;
  value.page.runState.set("completed");
  const sending = submit(value);
  assert.equal(value.page.runState(), null);
  pending.reject(new Error("Synthetic submit rejection"));
  await sending;
  assert.equal(value.page.runState(), null);
  assert.equal(value.streams.length, 0);
  assert.equal(value.page.hasPendingSubmission, true);
  assert.equal(value.page.messages().length, 2);
  assert.equal(value.page.messages().at(-1).retrySubmission, true);
  value.page.inputText = "different request";
  assert.equal(value.page.canSubmitChatInput(), false);
});

for (const text of ["x".repeat(8193), "ก".repeat(2731), "🙂".repeat(2049)]) {
  test(`oversized UTF-8 input (${Buffer.byteLength(text)} bytes) leaves the composer editable without submitting`, async (t) => {
    const value = fixture(t);
    value.page.activeConversation.set(null);
    let creations = 0;
    value.api.createConversation = async () => {
      creations += 1;
      return value.conversation;
    };
    value.page.inputText = text;
    await value.page.handleSend();
    assert.equal(creations, 0);
    assert.equal(value.sendCalls.length, 0);
    assert.equal(value.page.hasPendingSubmission, false);
    assert.equal(value.page.isStreaming(), false);
    assert.equal(value.page.inputText, text);
    assert.deepEqual(value.page.messages(), []);
    assert.match(value.page.error(), /8 KiB/u);
    value.page.inputText = "corrected input";
    assert.equal(value.page.canSubmitChatInput(), true);
    await value.page.handleSend();
    assert.equal(value.sendCalls.length, 1);
    assert.equal(value.page.hasPendingSubmission, false);
  });
}

test("a Thai message at exactly 8192 UTF-8 bytes is accepted by the client", async (t) => {
  const value = fixture(t);
  const text = `${"ก".repeat(2730)}xx`;
  assert.equal(Buffer.byteLength(text), 8192);
  value.page.inputText = text;
  await value.page.handleSend();
  assert.equal(value.sendCalls.length, 1);
  assert.equal(value.sendCalls[0][1], text);
});

test("a definite submission rejection releases the pending key and allows a corrected new request", async (t) => {
  const value = fixture(t);
  value.api.sendMessage = async (...args) => {
    value.sendCalls.push(args);
    if (value.sendCalls.length === 1) {
      throw new ChatSubmissionRejectedError("System rejected the input");
    }
    return {
      runId: value.runId,
      messageId: crypto.randomUUID(),
      state: "accepted",
      replayed: false,
    };
  };
  await submit(value);
  assert.equal(value.page.hasPendingSubmission, false);
  assert.equal(value.page.isStreaming(), false);
  assert.equal(value.page.messages().at(-1).retrySubmission, false);
  value.page.inputText = "corrected input";
  assert.equal(value.page.canSubmitChatInput(), true);
  await value.page.handleSend();
  assert.equal(value.sendCalls.length, 2);
  assert.notEqual(value.sendCalls[0][2], value.sendCalls[1][2]);
  assert.equal(value.sendCalls[1][1], "corrected input");
  assert.equal(value.page.hasPendingSubmission, false);
});

test("an ambiguous accepted submission retries with the same key and no duplicate messages", async (t) => {
  const value = fixture(t);
  const acceptedByKey = new Map();
  value.api.sendMessage = async (...args) => {
    value.sendCalls.push(args);
    const [conversationId, text, idempotencyKey, enableAudio] = args;
    assert.equal(conversationId, value.conversation.id);
    assert.equal(text, "ทดสอบสถานะ");
    assert.equal(enableAudio, false);
    let runId = acceptedByKey.get(idempotencyKey);
    if (!runId) {
      runId = value.runId;
      acceptedByKey.set(idempotencyKey, runId);
      throw new Error("Synthetic response lost after System accepted request");
    }
    return {
      runId,
      messageId: crypto.randomUUID(),
      state: "running",
      replayed: true,
    };
  };

  await submit(value);
  assert.equal(value.sendCalls.length, 1);
  assert.equal(value.page.messages().length, 2);
  const assistant = value.page.messages().at(-1);
  assert.equal(assistant.retrySubmission, true);
  assert.equal(value.page.isStreaming(), false);
  assert.equal(value.page.hasPendingSubmission, true);
  assert.equal(value.page.inputText, "ทดสอบสถานะ");

  await value.page.retrySubmission(assistant.id);

  assert.equal(value.sendCalls.length, 2);
  assert.equal(value.sendCalls[0][0], value.sendCalls[1][0]);
  assert.equal(value.sendCalls[0][1], value.sendCalls[1][1]);
  assert.equal(value.sendCalls[0][2], value.sendCalls[1][2]);
  assert.equal(value.sendCalls[0][3], value.sendCalls[1][3]);
  assert.match(value.sendCalls[0][2], /^msg_[0-9a-f-]{36}$/u);
  assert.equal(acceptedByKey.size, 1);
  assert.equal(value.page.messages().length, 2);
  assert.equal(value.page.messages().at(-1).id, assistant.id);
  assert.equal(value.page.messages().at(-1).runId, value.runId);
  assert.equal(value.page.messages().at(-1).retrySubmission, false);
  assert.equal(value.page.hasPendingSubmission, false);
  assert.equal(value.page.inputText, "");
  assert.equal(value.page.activeRunId(), value.runId);
  assert.equal(value.page.isStreaming(), true);
  assert.equal(value.streams.length, 1);
});

test("a rejected retry cannot release a submission whose earlier acceptance is uncertain", async (t) => {
  const value = fixture(t);
  value.api.sendMessage = async (...args) => {
    value.sendCalls.push(args);
    if (value.sendCalls.length === 1) {
      throw new Error("Synthetic response lost after acceptance");
    }
    if (value.sendCalls.length === 2) {
      throw new ChatSubmissionRejectedError("Synthetic expired device session");
    }
    return {
      runId: value.runId,
      messageId: crypto.randomUUID(),
      state: "running",
      replayed: true,
    };
  };
  await submit(value);
  const assistantId = value.page.messages().at(-1).id;
  await value.page.retrySubmission(assistantId);
  assert.equal(value.page.hasPendingSubmission, true);
  assert.equal(value.page.messages().at(-1).retrySubmission, true);
  assert.equal(value.page.isStreaming(), false);
  value.page.inputText = "different input after retry rejection";
  assert.equal(value.page.canSubmitChatInput(), false);
  await value.page.startNewConversation();
  assert.equal(value.page.activeConversation().id, value.conversation.id);
  await value.page.retrySubmission(assistantId);
  assert.equal(value.sendCalls.length, 3);
  assert.deepEqual(value.sendCalls[1], value.sendCalls[0]);
  assert.deepEqual(value.sendCalls[2], value.sendCalls[0]);
  assert.equal(value.page.messages().length, 2);
  assert.equal(value.page.hasPendingSubmission, false);
  assert.equal(value.page.activeRunId(), value.runId);
  assert.equal(value.page.inputText, "different input after retry rejection");
});

for (const terminal of ["completed", "failed", "cancelled"]) {
  test(`live persisted ${terminal} state survives stream completion`, async (t) => {
    const value = fixture(t);
    const stream = await submit(value);
    stream.onEvent(event(value.runId, "run.state", { state: "running" }));
    assert.equal(value.page.runState(), "running");
    stream.onEvent(event(value.runId, "run.state", { state: terminal }, 2));
    await stream.onComplete();
    assert.equal(value.page.runState(), terminal);
    assert.equal(value.page.runStateLabel, labels[terminal]);
    assert.equal(value.page.activeRunId(), null);
    assert.equal(value.page.isStreaming(), false);
  });
}

test("text.final and response.completed do not invent a terminal run state", async (t) => {
  const value = fixture(t, { sendState: "running" });
  const stream = await submit(value);
  stream.onEvent(
    event(value.runId, "text.final", { text: "Synthetic final text" }),
  );
  stream.onEvent(
    event(
      value.runId,
      "response.completed",
      { messageId: crypto.randomUUID() },
      2,
    ),
  );
  assert.equal(value.page.messages().at(-1).text, "Synthetic final text");
  assert.equal(value.page.runState(), "running");
  assert.equal(value.page.isStreaming(), true);
});

test("first-text telemetry distinguishes a stream delta from final-only delivery", async (t) => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const browserWindow = new EventTarget();
  const details = [];
  browserWindow.addEventListener("gf:chat-first-text-latency", (event) => {
    details.push(event.detail);
  });
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: browserWindow,
  });
  t.after(() => {
    if (originalWindow) {
      Object.defineProperty(globalThis, "window", originalWindow);
    } else {
      delete globalThis.window;
    }
  });

  const streamed = fixture(t, { sendState: "running" });
  const streamedRun = await submit(streamed);
  streamedRun.onEvent(event(streamed.runId, "text.delta", { text: "first" }));
  streamedRun.onEvent(
    event(streamed.runId, "text.final", { text: "final" }, 2),
  );
  assert.equal(details.length, 1);
  assert.equal(details[0].runId, streamed.runId);
  assert.equal(details[0].source, "text.delta");
  assert.ok(Number.isFinite(details[0].durationMs));
  assert.equal("text" in details[0], false);

  const finalOnly = fixture(t, { sendState: "running" });
  const finalOnlyRun = await submit(finalOnly);
  finalOnlyRun.onEvent(
    event(finalOnly.runId, "text.final", { text: "complete reply" }),
  );
  assert.equal(details.length, 2);
  assert.equal(details[1].runId, finalOnly.runId);
  assert.equal(details[1].source, "text.final");
  assert.ok(Number.isFinite(details[1].durationMs));
  assert.equal("text" in details[1], false);
});

test("optional System degradation can precede actual completed state", async (t) => {
  const value = fixture(t, { sendState: "running" });
  const stream = await submit(value);
  stream.onEvent(
    event(value.runId, "run.error", {
      code: "AUDIO_UNAVAILABLE",
      retryable: false,
    }),
  );
  assert.match(value.page.error(), /AUDIO_UNAVAILABLE/u);
  assert.equal(value.page.runState(), "running");
  stream.onEvent(event(value.runId, "run.state", { state: "completed" }, 2));
  await stream.onComplete();
  assert.equal(value.page.runState(), "completed");
});

test("model error becomes failed only on actual System failed state", async (t) => {
  const value = fixture(t, { sendState: "running" });
  const stream = await submit(value);
  stream.onEvent(
    event(value.runId, "run.error", {
      code: "MODEL_UNAVAILABLE",
      retryable: true,
    }),
  );
  assert.equal(value.page.runState(), "running");
  assert.match(value.page.error(), /MODEL_UNAVAILABLE/u);
  stream.onEvent(event(value.runId, "run.state", { state: "failed" }, 2));
  await stream.onComplete();
  assert.equal(value.page.runState(), "failed");
});

test("connection recovery reattaches once at the last accepted cursor without resubmitting", async (t) => {
  const value = fixture(t, { sendState: "running" });
  value.api.getActiveRun = async () => ({
    runId: value.runId,
    state: "running",
    lastEventSequence: 3,
  });
  const stream = await submit(value);
  stream.onEvent(event(value.runId, "run.state", { state: "running" }, 2));
  stream.onError(new Error("Synthetic relay failure"));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(value.streams.length, 2);
  assert.equal(value.streams[1].initialSequence, 2);
  assert.equal(value.page.activeRunId(), value.runId);
  assert.equal(value.page.isStreaming(), true);
  assert.equal(value.sendCalls.length, 1);

  value.streams[1].onError(new Error("Repeated relay failure"));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(value.page.runState(), "running");
  assert.equal(value.page.runStateLabel, labels.running);
  assert.match(value.page.error(), /ยังยืนยันสถานะล่าสุดไม่ได้/u);
  assert.equal(value.page.activeRunId(), null);
  assert.equal(value.page.isStreaming(), false);
  assert.equal(value.sendCalls.length, 1);
});

test("connection recovery reloads canonical messages after the run becomes terminal", async (t) => {
  const value = fixture(t, { sendState: "running" });
  const canonicalMessages = [
    {
      id: crypto.randomUUID(),
      runId: value.runId,
      role: "user",
      content: "Synthetic user message",
      createdAt: "2026-10-14T00:00:01.000Z",
    },
    {
      id: crypto.randomUUID(),
      runId: value.runId,
      role: "assistant",
      content: "Synthetic completed response",
      createdAt: "2026-10-14T00:00:02.000Z",
    },
  ];
  value.api.getActiveRun = async () => null;
  value.api.listMessages = async () => canonicalMessages;
  const stream = await submit(value);
  stream.onError(new Error("Synthetic relay disconnect after completion"));
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(
    value.page.messages(),
    canonicalMessages.map((message) => ({
      id: message.id,
      runId: message.runId,
      role: message.role,
      text: message.content,
      createdAt: message.createdAt,
    })),
  );
  assert.equal(value.page.runState(), "completed");
  assert.equal(value.page.activeRunId(), null);
  assert.equal(value.page.isStreaming(), false);
  assert.equal(value.page.error(), null);
  assert.equal(value.sendCalls.length, 1);
});

test("connection recovery attaches to a newer canonical run without resubmitting", async (t) => {
  const value = fixture(t, { sendState: "running" });
  const newerRunId = crypto.randomUUID();
  value.api.getActiveRun = async () => ({
    runId: newerRunId,
    state: "running",
    lastEventSequence: 1,
  });
  const stream = await submit(value);
  stream.onError(new Error("Synthetic stale run stream"));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(value.page.activeRunId(), newerRunId);
  assert.equal(value.streams.length, 2);
  assert.equal(value.streams[1].runId, newerRunId);
  assert.equal(value.streams[1].initialSequence, 1);
  assert.equal(value.sendCalls.length, 1);
});

test("resume seeds active metadata and applies bounded historical run states", async (t) => {
  const value = fixture(t);
  const observed = [];
  const setState = value.page.runState.set;
  value.page.runState.set = (state) => {
    observed.push(state);
    setState(state);
  };
  value.api.getActiveRun = async () => ({
    runId: value.runId,
    state: "running",
    lastEventSequence: 2,
  });
  value.api.replayRunEventsThrough = async (id, sequence, onEvent) => {
    assert.equal(id, value.runId);
    assert.equal(sequence, 2);
    onEvent(event(id, "run.state", { state: "accepted" }));
    onEvent(event(id, "run.state", { state: "running" }, 2));
  };
  await value.page.resumeActiveRun(value.conversation.id);
  assert.deepEqual(observed, ["running", "accepted", "running"]);
  assert.equal(value.page.runState(), "running");
  assert.equal(value.streams[0].initialSequence, 2);
});

test("resume with an existing assistant uses actual metadata without historical replay", async (t) => {
  const value = fixture(t);
  value.page.messages.set([
    {
      id: crypto.randomUUID(),
      role: "assistant",
      runId: value.runId,
      text: "Synthetic saved text",
    },
  ]);
  value.api.getActiveRun = async () => ({
    runId: value.runId,
    state: "accepted",
    lastEventSequence: 1,
  });
  await value.page.resumeActiveRun(value.conversation.id);
  assert.equal(value.page.runState(), "accepted");
  assert.equal(value.replayCalls.length, 0);
  assert.equal(value.streams[0].initialSequence, 1);
});

test("a persisted assistant cannot start or play speech while its run is reattaching", async (t) => {
  const value = fixture(t);
  const message = {
    id: crypto.randomUUID(),
    role: "assistant",
    runId: value.runId,
    text: "Synthetic final text while the run is active",
  };
  value.page.messages.set([message]);
  value.page.activeRunId.set(value.runId);
  value.page.isStreaming.set(true);
  value.runtimeConfig.systemAudioEnabled = true;

  const speechRequests = [];
  value.api.synthesizeMessageAudio = async (...args) => {
    speechRequests.push(args);
    return [];
  };
  value.page.generatedSpeech.set(message.id, {
    conversationId: value.conversation.id,
    items: [
      {
        audioId: "synthetic-audio",
        blob: new Blob(),
        durationMs: 100,
        url: "blob:synthetic-audio",
      },
    ],
  });

  await value.page.createSpeech(message);
  value.page.playSpeech(message.id);

  assert.equal(value.page.isMessageRunActive(message), true);
  assert.deepEqual(speechRequests, []);
  assert.equal(value.audioInterruptions, 0);
  assert.deepEqual(value.enqueuedAudio, []);
  assert.match(
    ChatPageComponent.componentMetadata.template,
    /audioEnabled &&\s+msg\.role === "assistant" &&\s+!msg\.isStreaming &&\s+!isMessageRunActive\(msg\)/u,
  );
});

function generatedSpeechFixture(t) {
  const value = fixture(t);
  value.runtimeConfig.systemAudioEnabled = true;
  const message = {
    id: crypto.randomUUID(),
    role: "assistant",
    text: "คำตอบสำหรับทดสอบเสียง",
  };
  value.page.messages.set([message]);
  const pending = deferred();
  const chunks = ["first", "second"].map((text) => ({
    audioId: crypto.randomUUID(),
    durationMs: 250,
    blob: new Blob([text], { type: "audio/wav" }),
  }));
  value.api.synthesizeMessageAudio = () => pending.promise;
  return { ...value, message, pending, chunks };
}

test("manual speech plays automatically once generation finishes, in chunk order", async (t) => {
  const value = generatedSpeechFixture(t);
  const generating = value.page.createSpeech(value.message);
  assert.equal(value.page.generatingAudioFor(), value.message.id);
  assert.deepEqual(value.enqueuedAudio, []);
  value.pending.resolve(value.chunks);
  await generating;
  assert.deepEqual(
    value.enqueuedAudio.map((item) => item.id),
    value.chunks.map((item) => item.audioId),
  );
  assert.equal(value.page.hasSpeech(value.message.id), true);
  assert.equal(value.page.generatingAudioFor(), null);
});

for (const action of ["stop", "new message"]) {
  test(`a later ${action} prevents delayed generation from starting playback`, async (t) => {
    const value = generatedSpeechFixture(t);
    const generating = value.page.createSpeech(value.message);
    if (action === "stop") value.page.stopSpeech();
    else await submit(value);
    value.pending.resolve(value.chunks);
    await generating;
    assert.deepEqual(value.enqueuedAudio, []);
    assert.equal(value.page.hasSpeech(value.message.id), true);
    if (action === "stop") {
      value.page.playSpeech(value.message.id);
      assert.equal(value.enqueuedAudio.length, 2);
    }
  });
}

for (const action of ["change conversation", "remove message"]) {
  test(`late generated speech is discarded after ${action}`, async (t) => {
    const value = generatedSpeechFixture(t);
    const generating = value.page.createSpeech(value.message);
    if (action === "change conversation")
      await value.page.startNewConversation();
    else value.page.messages.set([]);
    value.pending.resolve(value.chunks);
    await generating;
    assert.deepEqual(value.enqueuedAudio, []);
    assert.deepEqual(
      value.deletedAudioIds,
      value.chunks.map((item) => item.audioId),
    );
    assert.equal(value.page.hasSpeech(value.message.id), false);
  });
}

test("failed manual generation reports its error without starting playback", async (t) => {
  const value = generatedSpeechFixture(t);
  const generating = value.page.createSpeech(value.message);
  value.pending.reject(new Error("controlled speech failure"));
  await generating;
  assert.deepEqual(value.enqueuedAudio, []);
  assert.equal(value.page.error(), "controlled speech failure");
  assert.equal(value.page.generatingAudioFor(), null);
});

test("stale live events, errors and completion cannot overwrite a new run", async (t) => {
  const value = fixture(t);
  const stream = await submit(value);
  const newRunId = crypto.randomUUID();
  value.page.activeRunId.set(newRunId);
  value.page.runState.set("running");
  value.page.error.set(null);
  stream.onEvent(event(value.runId, "run.state", { state: "failed" }));
  stream.onEvent(
    event(value.runId, "text.delta", { text: "Stale content" }, 2),
  );
  stream.onError(new Error("Stale connection failure"));
  await stream.onComplete();
  assert.equal(value.page.runState(), "running");
  assert.equal(value.page.activeRunId(), newRunId);
  assert.equal(value.page.isStreaming(), true);
  assert.equal(value.page.error(), null);
  assert.equal(value.page.messages().at(-1).text, "");
});

test("completion rechecks current run after pending audio cleanup", async (t) => {
  const value = fixture(t);
  const stream = await submit(value);
  const pending = deferred();
  value.page.streamedAudioChains.set(value.runId, pending.promise);
  const completing = stream.onComplete();
  const newRunId = crypto.randomUUID();
  value.page.activeRunId.set(newRunId);
  value.page.runState.set("running");
  pending.resolve();
  await completing;
  assert.equal(value.page.runState(), "running");
  assert.equal(value.page.activeRunId(), newRunId);
  assert.equal(value.page.isStreaming(), true);
});

test("stale historical replay cannot overwrite a newly attached run", async (t) => {
  const value = fixture(t);
  const pending = deferred();
  let replayEvent;
  value.api.getActiveRun = async () => ({
    runId: value.runId,
    state: "running",
    lastEventSequence: 1,
  });
  value.api.replayRunEventsThrough = async (_id, _sequence, onEvent) => {
    replayEvent = onEvent;
    await pending.promise;
  };
  const resuming = value.page.resumeActiveRun(value.conversation.id);
  await Promise.resolve();
  const newRunId = crypto.randomUUID();
  value.page.activeRunId.set(newRunId);
  value.page.runState.set("accepted");
  replayEvent(event(value.runId, "run.state", { state: "failed" }));
  pending.resolve();
  await resuming;
  assert.equal(value.page.runState(), "accepted");
  assert.equal(value.page.activeRunId(), newRunId);
  assert.equal(value.streams.length, 0);
});

test("confirmed cancellation displays cancelled and ignores late old-run events", async (t) => {
  const value = fixture(t, { sendState: "running" });
  const stream = await submit(value);
  const replayAbort = new AbortController();
  const pendingCancel = deferred();
  value.api.cancelRun = () => pendingCancel.promise;
  value.page.resumeAbort = replayAbort;
  stream.onEvent(event(value.runId, "text.delta", { text: "ก่อนหยุด" }, 2));
  const cancellation = value.page.cancelCurrentRun();
  assert.equal(stream.stops, 1);
  assert.equal(value.page.cancelling(), true);
  assert.equal(replayAbort.signal.aborted, true);
  stream.onEvent(event(value.runId, "text.delta", { text: "late text" }, 3));
  const audioObjectId = crypto.randomUUID();
  stream.onEvent(
    event(
      value.runId,
      "audio.chunk",
      {
        audioObjectId,
        utteranceId: crypto.randomUUID(),
        chunkId: crypto.randomUUID(),
        chunkIndex: 0,
        mime: "audio/wav",
        sampleRate: 24000,
        durationMs: 250,
      },
      4,
    ),
  );
  await value.page.streamedAudioChains.get(value.runId);
  const partialText = value.page
    .messages()
    .find((message) => message.role === "assistant")?.text;
  assert.equal(partialText, "ก่อนหยุด");
  assert.deepEqual(value.deletedAudioIds, [audioObjectId]);
  assert.equal(value.enqueuedAudio.length, 0);
  pendingCancel.resolve({ cancelled: true });
  await cancellation;
  assert.equal(value.page.cancelling(), false);
  assert.equal(value.page.runState(), "cancelled");
  assert.equal(value.page.runStateLabel, labels.cancelled);
  assert.equal(value.page.activeRunId(), null);
  assert.equal(value.page.streamedAudioChains.has(value.runId), false);
  assert.equal(value.page.streamedAudioChunkIds.has(value.runId), false);
  assert.equal(value.page.mutedStreamAudioRuns.has(value.runId), false);
  assert.equal(value.page.locallyStoppedStreamRuns.has(value.runId), false);
  assert.equal(value.page.lastRunEventSequences.has(value.runId), false);
  assert.equal(
    value.page.messages().find((message) => message.role === "assistant")?.text,
    "หยุดการตอบแล้ว",
  );
  stream.onEvent(event(value.runId, "run.state", { state: "completed" }));
  assert.equal(value.page.runState(), "cancelled");
});

test("cancellation interrupts playback and discards an audio fetch already in flight", async (t) => {
  const value = fixture(t, { sendState: "running" });
  const stream = await submit(value);
  const audioObjectId = crypto.randomUUID();
  const pendingAudio = deferred();
  const fetchStarted = deferred();
  value.api.fetchAudioObject = () => {
    fetchStarted.resolve();
    return pendingAudio.promise;
  };
  stream.onEvent(
    event(
      value.runId,
      "audio.chunk",
      {
        audioObjectId,
        utteranceId: crypto.randomUUID(),
        chunkId: crypto.randomUUID(),
        chunkIndex: 0,
        mime: "audio/wav",
        sampleRate: 24000,
        durationMs: 250,
      },
      2,
    ),
  );
  await fetchStarted.promise;

  const interruptionsBeforeStop = value.audioInterruptions;
  const pendingCancel = deferred();
  value.api.cancelRun = () => pendingCancel.promise;
  const cancellation = value.page.cancelCurrentRun();
  assert.equal(value.audioInterruptions, interruptionsBeforeStop + 1);

  pendingCancel.resolve({ cancelled: true });
  await cancellation;
  assert.equal(value.page.runState(), "cancelled");
  assert.equal(value.page.mutedStreamAudioRuns.has(value.runId), true);

  pendingAudio.resolve(new Blob(["fixture"], { type: "audio/wav" }));
  await value.page.streamedAudioChains.get(value.runId);
  assert.deepEqual(value.enqueuedAudio, []);
  assert.deepEqual(value.deletedAudioIds, [audioObjectId]);
  assert.equal(value.page.streamedAudioChains.has(value.runId), false);
  assert.equal(value.page.streamedAudioChunkIds.has(value.runId), false);
  assert.equal(value.page.mutedStreamAudioRuns.has(value.runId), false);
  assert.equal(value.page.locallyStoppedStreamRuns.has(value.runId), false);
  assert.equal(value.page.lastRunEventSequences.has(value.runId), false);
});

test("streamed audio prefetch starts two downloads, caps concurrency, and publishes in event order", async (t) => {
  const value = fixture(t, { sendState: "running" });
  const stream = await submit(value);
  const downloads = [deferred(), deferred(), deferred()];
  const ids = downloads.map(() => crypto.randomUUID());
  const chunkIds = downloads.map(() => crypto.randomUUID());
  const started = [];
  value.api.fetchAudioObject = (id) => {
    const index = ids.indexOf(id);
    started.push(index);
    return downloads[index].promise;
  };
  for (let index = 0; index < downloads.length; index++) {
    stream.onEvent(
      event(
        value.runId,
        "audio.chunk",
        {
          audioObjectId: ids[index],
          utteranceId: crypto.randomUUID(),
          chunkId: chunkIds[index],
          chunkIndex: index,
          mime: "audio/wav",
          sampleRate: 24000,
          durationMs: 250,
        },
        index + 2,
      ),
    );
  }
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(started, [0, 1]);
  downloads[1].resolve(new Blob(["second"], { type: "audio/wav" }));
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(started, [0, 1, 2]);
  assert.equal(
    value.enqueuedAudio.length,
    0,
    "a faster second download must not overtake the first",
  );
  downloads[2].resolve(new Blob(["third"], { type: "audio/wav" }));
  downloads[0].resolve(new Blob(["first"], { type: "audio/wav" }));
  await value.page.streamedAudioChains.get(value.runId);
  assert.deepEqual(
    value.enqueuedAudio.map((item) => item.id),
    chunkIds,
  );
  value.page.clearGeneratedSpeech();
});

for (const cancelBeforeDownload of [false, true]) {
  test(`queued audio prefetch does not start a new download after cancellation (same batch: ${cancelBeforeDownload})`, async (t) => {
    const value = fixture(t, { sendState: "running" });
    const stream = await submit(value);
    const downloads = [deferred(), deferred(), deferred()];
    const ids = downloads.map(() => crypto.randomUUID());
    const started = [];
    value.api.fetchAudioObject = (id) => {
      const index = ids.indexOf(id);
      started.push(index);
      return downloads[index].promise;
    };
    for (let index = 0; index < downloads.length; index++) {
      stream.onEvent(
        event(
          value.runId,
          "audio.chunk",
          {
            audioObjectId: ids[index],
            utteranceId: crypto.randomUUID(),
            chunkId: crypto.randomUUID(),
            chunkIndex: index,
            mime: "audio/wav",
            sampleRate: 24000,
            durationMs: 250,
          },
          index + 2,
        ),
      );
    }
    if (cancelBeforeDownload) {
      value.page.mutedStreamAudioRuns.add(value.runId);
      value.page.cleanupStreamAudioRunAfterPending(value.runId);
    } else {
      await new Promise((resolve) => setImmediate(resolve));
      assert.deepEqual(started, [0, 1]);
      await value.page.cancelCurrentRun();
    }
    await new Promise((resolve) => setImmediate(resolve));
    downloads[1].resolve(new Blob(["second"], { type: "audio/wav" }));
    downloads[0].resolve(new Blob(["first"], { type: "audio/wav" }));
    await value.page.streamedAudioChains.get(value.runId);
    assert.deepEqual(started, cancelBeforeDownload ? [] : [0, 1]);
    assert.equal(value.enqueuedAudio.length, 0);
  });
}

test("unconfirmed cancellation suppresses late text and audio while the run stays active", async (t) => {
  const value = fixture(t, { sendState: "running" });
  const stream = await submit(value);
  stream.onEvent(event(value.runId, "text.delta", { text: "ก่อนหยุด" }, 2));
  value.api.cancelRun = async () => ({ cancelled: false });
  value.api.getActiveRun = async () => ({
    runId: value.runId,
    state: "running",
    lastEventSequence: 4,
  });
  await value.page.cancelCurrentRun();
  assert.equal(stream.stops, 1);
  assert.equal(value.page.runState(), "running");
  assert.equal(value.page.activeRunId(), value.runId);
  assert.equal(value.page.isStreaming(), true);
  assert.equal(value.page.cancelling(), false);
  assert.match(value.page.error() ?? "", /หยุดแสดงข้อความใหม่ไว้แล้ว/u);
  assert.equal(value.streams.length, 2);
  const reattached = value.streams[1];
  assert.equal(reattached.initialSequence, 4);
  const audioObjectId = crypto.randomUUID();
  reattached.onEvent(
    event(value.runId, "text.delta", { text: "late text" }, 5),
  );
  reattached.onEvent(
    event(
      value.runId,
      "audio.chunk",
      {
        audioObjectId,
        utteranceId: crypto.randomUUID(),
        chunkId: crypto.randomUUID(),
        chunkIndex: 0,
        mime: "audio/wav",
        sampleRate: 24000,
        durationMs: 250,
      },
      6,
    ),
  );
  await value.page.streamedAudioChains.get(value.runId);
  assert.equal(
    value.page.messages().find((message) => message.role === "assistant")?.text,
    "ก่อนหยุด",
  );
  assert.deepEqual(value.deletedAudioIds, [audioObjectId]);
  assert.equal(value.enqueuedAudio.length, 0);
  reattached.onEvent(
    event(value.runId, "run.state", { state: "completed" }, 7),
  );
  await reattached.onComplete();
  assert.equal(value.page.runState(), "completed");
  assert.equal(value.page.runStateLabel, labels.completed);
  assert.equal(value.page.activeRunId(), null);
  assert.equal(value.page.isStreaming(), false);
  assert.equal(
    value.page.messages().find((message) => message.role === "assistant")?.text,
    "ก่อนหยุด",
  );
});

test("unsuccessful cancellation during historical replay still attaches the live listener", async (t) => {
  const value = fixture(t);
  const pending = deferred();
  let replaySignal;
  value.api.getActiveRun = async () => ({
    runId: value.runId,
    state: "running",
    lastEventSequence: 1,
  });
  value.api.replayRunEventsThrough = async (
    _id,
    _sequence,
    _onEvent,
    signal,
  ) => {
    replaySignal = signal;
    await pending.promise;
  };
  value.api.cancelRun = async () => ({ cancelled: false });
  const resuming = value.page.resumeActiveRun(value.conversation.id);
  await Promise.resolve();
  await value.page.cancelCurrentRun();
  assert.equal(replaySignal.aborted, true);
  assert.equal(value.page.activeRunId(), value.runId);
  pending.resolve();
  await resuming;
  assert.equal(value.streams.length, 1);
  const stream = value.streams[0];
  assert.equal(stream.initialSequence, 1);
  stream.onEvent(event(value.runId, "run.state", { state: "completed" }, 2));
  await stream.onComplete();
  assert.equal(value.page.runState(), "completed");
  assert.equal(value.page.activeRunId(), null);
});

test("stale cancellation acknowledgement cannot cancel or stop a new run", async (t) => {
  const value = fixture(t, { sendState: "running" });
  const stream = await submit(value);
  const pending = deferred();
  value.api.cancelRun = () => pending.promise;
  const cancelling = value.page.cancelCurrentRun();
  const newRunId = crypto.randomUUID();
  value.page.activeRunId.set(newRunId);
  value.page.runState.set("accepted");
  pending.resolve({ cancelled: true });
  await cancelling;
  assert.equal(value.page.runState(), "accepted");
  assert.equal(value.page.activeRunId(), newRunId);
  assert.equal(value.page.isStreaming(), true);
  assert.equal(stream.stops, 1);
  assert.equal(value.page.cancelling(), false);
});

test("new conversation and conversation selection clear a previous run status", async (t) => {
  const value = fixture(t);
  value.page.runState.set("completed");
  await value.page.createConversation();
  assert.equal(value.page.runState(), null);
  value.page.runState.set("failed");
  await value.page.selectConversation(value.conversation.id);
  assert.equal(value.page.runState(), null);
});

test("conversation selection blocks new submission until active-run reconciliation finishes", async (t) => {
  const value = fixture(t);
  const selected = { ...value.conversation, id: crypto.randomUUID() };
  value.page.conversations.set([value.conversation, selected]);
  const activeRun = deferred();
  value.api.getActiveRun = () => activeRun.promise;

  const selection = value.page.selectConversation(selected.id);
  try {
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(
      value.page.canSubmitChatInput(),
      false,
      "the composer stays blocked while the selected run state is unknown",
    );
    value.page.inputText = "A new message during conversation restore";
    await value.page.handleSend();
    assert.equal(value.sendCalls.length, 0);
  } finally {
    activeRun.resolve(null);
    await selection;
  }
  assert.equal(value.page.reconcilingConversation(), false);
  value.page.inputText = "After conversation reconciliation";
  assert.equal(value.page.canSubmitChatInput(), true);
});

test("browser reconnect blocks new submission until active-run reconciliation finishes", async (t) => {
  const value = fixture(t);
  const activeRun = deferred();
  value.api.getActiveRun = () => activeRun.promise;

  const reconciliation = value.page.reconcileAfterReconnect();
  try {
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(value.page.canSubmitChatInput(), false);
    value.page.inputText = "A new message during reconnect reconciliation";
    await value.page.handleSend();
    assert.equal(value.sendCalls.length, 0);
  } finally {
    activeRun.resolve(null);
    await reconciliation;
  }
  assert.equal(value.page.reconcilingConversation(), false);
  value.page.inputText = "After reconnect reconciliation";
  assert.equal(value.page.canSubmitChatInput(), true);
});

for (const state of ["completed", "failed", "cancelled"]) {
  test(`reload restores canonical ${state} status even when an assistant final already exists`, async (t) => {
    const value = fixture(t);
    value.api.listMessages = async () => [
      {
        id: crypto.randomUUID(),
        runId: value.runId,
        role: "user",
        content: "controlled prompt",
        createdAt: "2026-10-14T00:00:01.000Z",
      },
      {
        id: crypto.randomUUID(),
        runId: value.runId,
        role: "assistant",
        content: "saved before terminal state",
        createdAt: "2026-10-14T00:00:02.000Z",
      },
    ];
    value.api.getRunStatus = async (id, conversationId) => {
      assert.equal(id, value.runId);
      assert.equal(conversationId, value.conversation.id);
      return { id, conversationId, state };
    };
    await value.page.resumeActiveRun(value.conversation.id);
    assert.equal(value.page.runState(), state);
    assert.equal(value.page.runStateLabel, labels[state]);
    assert.equal(value.page.activeRunId(), null);
    assert.equal(value.page.isStreaming(), false);
    assert.equal(value.streams.length, 0);
    assert.equal(value.sendCalls.length, 0);
  });
}

test("a delayed terminal-status response cannot overwrite a new active run", async (t) => {
  const value = fixture(t);
  value.page.messages.set([
    {
      id: crypto.randomUUID(),
      runId: value.runId,
      role: "user",
      text: "controlled",
    },
  ]);
  const pending = deferred();
  value.api.getRunStatus = () => pending.promise;
  const restoring = value.page.restoreLatestTerminalRunState(
    value.conversation.id,
  );
  const nextRunId = crypto.randomUUID();
  value.page.activeRunId.set(nextRunId);
  value.page.isStreaming.set(true);
  value.page.runState.set("running");
  pending.resolve({
    id: value.runId,
    conversationId: value.conversation.id,
    state: "cancelled",
  });
  await restoring;
  assert.equal(value.page.runState(), "running");
  assert.equal(value.page.activeRunId(), nextRunId);
});

test("a delayed message read cannot overwrite a newly selected conversation", async (t) => {
  const value = fixture(t);
  const pending = deferred();
  value.api.listMessages = () => pending.promise;
  const loading = value.page.loadMessages(value.conversation.id);
  const nextConversation = { ...value.conversation, id: crypto.randomUUID() };
  value.page.activeConversation.set(nextConversation);
  const currentMessages = [
    { id: crypto.randomUUID(), role: "user", text: "current conversation" },
  ];
  value.page.messages.set(currentMessages);
  pending.resolve([
    {
      id: crypto.randomUUID(),
      runId: value.runId,
      role: "user",
      content: "old conversation",
    },
  ]);
  await loading;
  assert.deepEqual(value.page.messages(), currentMessages);
});

test("status lookup failure does not infer completed state from a saved assistant row", async (t) => {
  const value = fixture(t);
  value.api.listMessages = async () => [
    {
      id: crypto.randomUUID(),
      runId: value.runId,
      role: "user",
      content: "controlled",
    },
  ];
  value.api.getRunStatus = async () => {
    throw new Error("controlled status unavailable");
  };
  await value.page.resumeActiveRun(value.conversation.id);
  assert.equal(value.page.runState(), null);
  assert.match(value.page.error(), /status unavailable/);
  assert.equal(value.sendCalls.length, 0);
});

test("empty Chat bootstrap and repeated reloads do not create conversations", async (t) => {
  const value = fixture(t);
  value.api.listConversations = async () => [];
  let created = 0;
  value.api.createConversation = async () => {
    created += 1;
    return value.conversation;
  };
  await value.page.loadConversations();
  await value.page.loadConversations();
  assert.equal(created, 0);
  assert.equal(value.page.activeConversation(), null);
  assert.deepEqual(value.page.messages(), []);
  assert.equal(value.page.isStreaming(), false);
});

test("browser reconnect reloads canonical terminal state without resubmitting", async (t) => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const browserWindow = new EventTarget();
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: browserWindow,
  });
  t.after(() => {
    if (originalWindow) {
      Object.defineProperty(globalThis, "window", originalWindow);
    } else {
      delete globalThis.window;
    }
  });

  const value = fixture(t);
  const userMessageId = crypto.randomUUID();
  const assistantMessageId = crypto.randomUUID();
  value.api.listConversations = async () => [value.conversation];
  value.api.listMessages = async () => [
    {
      id: userMessageId,
      runId: value.runId,
      role: "user",
      content: "Controlled canonical prompt",
    },
    {
      id: assistantMessageId,
      runId: value.runId,
      role: "assistant",
      content: "Canonical final answer",
    },
  ];
  value.api.getActiveRun = async () => null;
  value.api.getRunStatus = async (id, conversationId) => ({
    id,
    conversationId,
    state: "completed",
  });

  await value.page.ngOnInit();
  value.page.messages.set([
    {
      id: userMessageId,
      runId: value.runId,
      role: "user",
      text: "Controlled canonical prompt",
    },
    {
      id: assistantMessageId,
      runId: value.runId,
      role: "assistant",
      text: "Partial response before connection loss",
    },
  ]);
  value.page.runState.set("running");
  value.page.error.set("Connection lost; latest status could not be confirmed");
  browserWindow.dispatchEvent(new Event("online"));
  await new Promise((resolve) => setTimeout(resolve, 300));

  assert.equal(value.page.runState(), "completed");
  assert.equal(value.page.error(), null);
  assert.equal(value.page.messages().at(-1).text, "Canonical final answer");
  assert.equal(value.page.isStreaming(), false);
  assert.equal(value.sendCalls.length, 0);
  value.page.ngOnDestroy();
});

test("reconnect retries an offline conversation bootstrap without creating or resubmitting work", async (t) => {
  const value = fixture(t);
  value.page.activateConversation(null);
  value.page.conversations.set([]);
  value.api.listConversations = async () => {
    throw new Error("controlled offline bootstrap");
  };
  await value.page.loadConversations();
  assert.match(value.page.error(), /offline bootstrap/u);
  const pending = deferred();
  value.api.listConversations = () => pending.promise;
  value.api.listMessages = async () => [
    {
      id: crypto.randomUUID(),
      runId: value.runId,
      role: "assistant",
      content: "Existing canonical response",
    },
  ];
  const recovering = value.page.reconcileAfterReconnect();
  assert.equal(value.page.loading(), true);
  assert.equal(value.page.reconcilingConversation(), true);
  value.page.inputText = "must not create new work during reconnect";
  await value.page.handleSend();
  assert.equal(value.sendCalls.length, 0);
  pending.resolve([value.conversation]);
  await recovering;
  assert.equal(value.page.activeConversation().id, value.conversation.id);
  assert.equal(value.page.messages()[0].text, "Existing canonical response");
  assert.equal(value.page.error(), null);
  assert.equal(value.page.loading(), false);
  assert.equal(value.page.reconcilingConversation(), false);
  assert.equal(value.sendCalls.length, 0);
});

test("first submission reserves the busy state before delayed conversation creation", async (t) => {
  const value = fixture(t);
  value.page.activeConversation.set(null);
  const pending = deferred();
  let created = 0;
  value.api.createConversation = () => {
    created += 1;
    return pending.promise;
  };
  value.page.inputText = "first controlled prompt";
  const sending = value.page.handleSend();
  assert.equal(value.page.isStreaming(), true);
  value.page.inputText = "a second prompt while creation is pending";
  await value.page.handleSend();
  assert.equal(created, 1);
  pending.resolve(value.conversation);
  await sending;
  assert.equal(value.sendCalls.length, 1);
});

test("normal submit remains blocked while canonical bootstrap is pending", async (t) => {
  const value = fixture(t);
  const pending = deferred();
  value.api.listConversations = () => pending.promise;
  const bootstrap = value.page.loadConversations();
  value.page.inputText = "controlled prompt during bootstrap";
  assert.equal(value.page.canSubmitChatInput(), false);
  await value.page.handleSend();
  assert.equal(value.sendCalls.length, 0);
  pending.resolve([value.conversation]);
  await bootstrap;
});

test("a stale bootstrap reply cannot replace a newly active conversation", async (t) => {
  const value = fixture(t);
  const pending = deferred();
  value.api.listConversations = () => pending.promise;
  const bootstrap = value.page.loadConversations();
  value.page.isStreaming.set(true);
  value.page.activeRunId.set(value.runId);
  value.page.runState.set("running");
  pending.resolve([{ ...value.conversation, id: crypto.randomUUID() }]);
  await bootstrap;
  assert.equal(value.page.activeConversation().id, value.conversation.id);
  assert.equal(value.page.activeRunId(), value.runId);
  assert.equal(value.page.runState(), "running");
});

test("a new conversation clears previous write proposals before its first message", async (t) => {
  const value = fixture(t);
  value.page.writeConfirmations.set([writeProposal(value.conversation.id)]);
  await value.page.startNewConversation();
  assert.notEqual(value.page.activeConversation().id, value.conversation.id);
  assert.deepEqual(value.page.writeConfirmations(), []);
  value.page.inputText = "new conversation message";
  await value.page.handleSend();
  assert.equal(value.page.messages().length, 2);
  assert.deepEqual(value.page.writeConfirmations(), []);
});

test("conversation selection clears old proposals even when the new confirmation list fails", async (t) => {
  const value = fixture(t);
  const next = { ...value.conversation, id: crypto.randomUUID() };
  value.page.conversations.set([value.conversation, next]);
  value.page.writeConfirmations.set([writeProposal(value.conversation.id)]);
  const messages = deferred();
  value.api.listMessages = () => messages.promise;
  value.api.listWriteConfirmations = async () => {
    throw new Error("controlled confirmation list failure");
  };
  const selecting = value.page.selectConversation(next.id);
  assert.deepEqual(value.page.writeConfirmations(), []);
  messages.resolve([
    { id: crypto.randomUUID(), role: "user", content: "new conversation" },
  ]);
  await selecting;
  assert.equal(value.page.messages().length, 1);
  assert.deepEqual(value.page.writeConfirmations(), []);
});

test("a delayed confirmation list cannot repopulate proposals after leaving and returning to a conversation", async (t) => {
  const value = fixture(t);
  const oldProposal = writeProposal(value.conversation.id);
  const oldList = deferred();
  value.api.listWriteConfirmations = () => oldList.promise;
  const loading = value.page.loadWriteConfirmations(value.conversation.id);
  await value.page.startNewConversation();
  value.api.listWriteConfirmations = async () => [];
  await value.page.selectConversation(value.conversation.id);
  oldList.resolve([oldProposal]);
  await loading;
  assert.equal(value.page.activeConversation().id, value.conversation.id);
  assert.deepEqual(value.page.writeConfirmations(), []);
});

for (const method of ["confirmWriteProposal", "cancelWriteProposal"]) {
  test(`${method} still applies a current proposal decision`, async (t) => {
    const value = fixture(t);
    const current = writeProposal(value.conversation.id);
    const status =
      method === "confirmWriteProposal" ? "confirmed" : "cancelled";
    value.page.writeConfirmations.set([current]);
    value.api.confirmWriteConfirmation = value.api.cancelWriteConfirmation =
      async (conversationId, confirmationId) => {
        assert.equal(conversationId, current.conversationId);
        assert.equal(confirmationId, current.confirmationId);
        return {
          confirmation: { ...current, status },
          replayed: false,
          result: null,
        };
      };
    await value.page[method](current);
    assert.equal(value.page.writeConfirmations()[0].status, status);
    assert.equal(value.page.decidingConfirmationId(), null);
    assert.equal(value.page.error(), null);
    assert.ok(value.page.controlNotice());
  });

  test(`${method} rejects an item outside the active conversation list`, async (t) => {
    const value = fixture(t);
    const current = writeProposal(value.conversation.id);
    const stale = writeProposal(crypto.randomUUID());
    let calls = 0;
    value.api.confirmWriteConfirmation = value.api.cancelWriteConfirmation =
      async () => {
        calls += 1;
      };
    value.page.writeConfirmations.set([current]);
    await value.page[method](stale);
    await value.page[method]({
      ...current,
      confirmationId: crypto.randomUUID(),
    });
    assert.equal(calls, 0);
    assert.equal(value.page.decidingConfirmationId(), null);
  });

  for (const outcome of ["success", "failure"]) {
    test(`${method} ignores a stale ${outcome} after navigation without clearing a new decision`, async (t) => {
      const value = fixture(t);
      const original = writeProposal(value.conversation.id);
      value.page.writeConfirmations.set([original]);
      const oldDecision = deferred();
      value.api.confirmWriteConfirmation = value.api.cancelWriteConfirmation =
        () => oldDecision.promise;
      const deciding = value.page[method](original);
      assert.equal(
        value.page.decidingConfirmationId(),
        original.confirmationId,
      );
      await value.page.startNewConversation();
      assert.equal(value.page.decidingConfirmationId(), null);
      const current = writeProposal(value.page.activeConversation().id);
      value.page.writeConfirmations.set([current]);
      value.page.decidingConfirmationId.set(current.confirmationId);
      value.page.controlNotice.set("current conversation notice");
      if (outcome === "failure") {
        oldDecision.reject(new Error("old conversation decision failure"));
      } else {
        oldDecision.resolve({
          confirmation: {
            ...original,
            status:
              method === "confirmWriteProposal" ? "confirmed" : "cancelled",
          },
          result: null,
          replayed: false,
        });
      }
      await deciding;
      assert.deepEqual(value.page.writeConfirmations(), [current]);
      assert.equal(value.page.decidingConfirmationId(), current.confirmationId);
      assert.equal(value.page.controlNotice(), "current conversation notice");
      assert.equal(value.page.error(), null);
    });
  }
}

test("a list response read before confirmation cannot revert its confirmed card to pending", async (t) => {
  const value = fixture(t);
  const current = writeProposal(value.conversation.id);
  value.page.writeConfirmations.set([current]);
  const oldList = deferred();
  value.api.listWriteConfirmations = () => oldList.promise;
  const loading = value.page.loadWriteConfirmations(value.conversation.id);
  value.api.confirmWriteConfirmation = async () => ({
    confirmation: { ...current, status: "confirmed" },
    result: null,
    replayed: false,
  });
  await value.page.confirmWriteProposal(current);
  oldList.resolve([current]);
  await loading;
  assert.equal(value.page.writeConfirmations()[0].status, "confirmed");
});
