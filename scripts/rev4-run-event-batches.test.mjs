import assert from "node:assert/strict";
import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import "reflect-metadata";

import {
  Rev4ConversationActiveRunResponseSchema,
  Rev4CoreEventSchema,
  REV4_RELAY_EVENT_BATCH_MAX_ITEMS,
  Rev4RunEventBatchSchema,
} from "@secretary/contracts";
import { Rev4RunController } from "../apps/api/dist/assistant-runtime/rev4-conversation.controller.js";
import { consumeRunEventBatches } from "../apps/client/src/app/core/rev4-event-batch-stream.mjs";
import { replayRunEventBatches } from "../apps/client/src/app/core/rev4-event-batch-replay.mjs";

const RUN_ID = "90000000-0000-4000-8000-000000000001";
const OWNER_ID = "90000000-0000-4000-8000-000000000002";

function event(seq, type, data) {
  return Rev4CoreEventSchema.parse({
    contractVersion: "r4-ipc/0.2",
    runId: RUN_ID,
    epoch: 1,
    seq,
    timestamp: "2026-10-13T00:00:00.000Z",
    type,
    data,
  });
}

function batch(
  afterSequence,
  items,
  { hasMore = false, runTerminal = false } = {},
) {
  return {
    runId: RUN_ID,
    afterSequence,
    nextSequence: items.at(-1)?.sequence ?? afterSequence,
    hasMore,
    runTerminal,
    items,
  };
}

function response(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("Client starts the first event batch request without a startup delay", async () => {
  const abort = new AbortController();
  let requested = false;
  const completed = event(1, "run.state", { state: "completed" });
  const streaming = consumeRunEventBatches({
    runId: RUN_ID,
    signal: abort.signal,
    parseBatch: (value) => Rev4RunEventBatchSchema.safeParse(value),
    requestBatch(afterSequence) {
      requested = true;
      assert.equal(afterSequence, 0);
      return Promise.resolve(
        response(
          batch(0, [{ sequence: 1, event: completed }], { runTerminal: true }),
        ),
      );
    },
    onEvent() {},
    onComplete() {
      abort.abort();
    },
    onError(error) {
      throw error;
    },
  });

  assert.equal(requested, true);
  await streaming;
});

function apiRequest(events, state = "running") {
  const calls = [];
  const controller = new Rev4RunController(
    {
      getRun(ownerId, runId) {
        assert.equal(ownerId, OWNER_ID);
        assert.equal(runId, RUN_ID);
        return { state };
      },
      listEvents(ownerId, runId, afterSequence, limit) {
        assert.equal(ownerId, OWNER_ID);
        assert.equal(runId, RUN_ID);
        calls.push({ afterSequence, limit });
        return events
          .filter((item) => item.sequence > afterSequence)
          .slice(0, limit);
      },
    },
    {},
  );
  return { controller, calls };
}

test("System event batch route is owner-scoped, ordered, and bounded to eight events", async () => {
  const events = Array.from(
    { length: REV4_RELAY_EVENT_BATCH_MAX_ITEMS + 1 },
    (_, index) => ({
      sequence: index + 1,
      event: event(index + 1, "text.delta", { text: `segment ${index + 1}` }),
    }),
  );
  const { controller, calls } = apiRequest(events, "completed");
  const request = { rev4Principal: { ownerId: OWNER_ID } };

  const first = Rev4RunEventBatchSchema.parse(
    await controller.eventBatch(RUN_ID, "0", request),
  );
  assert.equal(first.items.length, REV4_RELAY_EVENT_BATCH_MAX_ITEMS);
  assert.equal(first.nextSequence, REV4_RELAY_EVENT_BATCH_MAX_ITEMS);
  assert.equal(first.hasMore, true);
  assert.equal(first.runTerminal, true);

  const second = Rev4RunEventBatchSchema.parse(
    await controller.eventBatch(RUN_ID, String(first.nextSequence), request),
  );
  assert.deepEqual(
    second.items.map((item) => item.sequence),
    [REV4_RELAY_EVENT_BATCH_MAX_ITEMS + 1],
  );
  assert.equal(second.hasMore, false);
  assert.deepEqual(calls, [
    { afterSequence: 0, limit: REV4_RELAY_EVENT_BATCH_MAX_ITEMS + 1 },
    {
      afterSequence: REV4_RELAY_EVENT_BATCH_MAX_ITEMS,
      limit: REV4_RELAY_EVENT_BATCH_MAX_ITEMS + 1,
    },
  ]);
  await assert.rejects(
    controller.eventBatch(RUN_ID, "-1", request),
    /afterSequence/u,
  );
});

test("Client accepts the shared System event batch capacity", async () => {
  const abort = new AbortController();
  const items = Array.from(
    { length: REV4_RELAY_EVENT_BATCH_MAX_ITEMS },
    (_, index) => {
      const sequence = index + 1;
      return {
        sequence,
        event:
          sequence === REV4_RELAY_EVENT_BATCH_MAX_ITEMS
            ? event(sequence, "run.state", { state: "completed" })
            : event(sequence, "text.delta", { text: `segment ${sequence}` }),
      };
    },
  );
  const seen = [];
  let completed = false;

  await consumeRunEventBatches({
    runId: RUN_ID,
    signal: abort.signal,
    parseBatch: (value) => Rev4RunEventBatchSchema.safeParse(value),
    requestBatch: () =>
      Promise.resolve(response(batch(0, items, { runTerminal: true }))),
    onEvent(item) {
      seen.push(item.seq);
    },
    onComplete() {
      completed = true;
      abort.abort();
    },
    onError(error) {
      throw error;
    },
  });

  assert.deepEqual(
    seen,
    items.map((item) => item.sequence),
  );
  assert.equal(completed, true);
});

test("System short long-poll returns on the first persisted text delta", async () => {
  const { Rev4ConversationService } =
    await import("../apps/api/dist/assistant-runtime/rev4-conversation.service.js");
  const run = { id: RUN_ID, state: "running" };
  const events = [];
  const repository = {
    getRun(ownerId, runId) {
      assert.equal(ownerId, OWNER_ID);
      assert.equal(runId, RUN_ID);
      return run;
    },
    listEvents(ownerId, runId, afterSequence, limit) {
      assert.equal(ownerId, OWNER_ID);
      assert.equal(runId, RUN_ID);
      return events
        .filter((item) => item.sequence > afterSequence)
        .slice(0, limit);
    },
    appendEvent(runId, value) {
      assert.equal(runId, RUN_ID);
      events.push({ sequence: value.seq, event: value });
      return true;
    },
  };
  const service = new Rev4ConversationService(repository, {});
  const startedAt = performance.now();
  const pending = service.waitForEventBatch(OWNER_ID, RUN_ID, 0, 9, {
    waitMs: 1750,
  });
  setTimeout(
    () =>
      service.appendRunEvent(RUN_ID, event(1, "text.delta", { text: "first" })),
    25,
  );

  const result = await pending;
  assert.ok(
    performance.now() - startedAt < 800,
    "wait should end before its deadline",
  );
  assert.deepEqual(
    result.rows.map((item) => item.sequence),
    [1],
  );
  assert.equal(result.rows[0].event.type, "text.delta");
});

test("System short long-poll is interrupted by request cancellation", async () => {
  const { Rev4ConversationService } =
    await import("../apps/api/dist/assistant-runtime/rev4-conversation.service.js");
  const run = { id: RUN_ID, state: "running" };
  const repository = {
    getRun() {
      return run;
    },
    listEvents() {
      return [];
    },
  };
  const service = new Rev4ConversationService(repository, {});
  const abort = new AbortController();
  const startedAt = performance.now();
  const pending = service.waitForEventBatch(OWNER_ID, RUN_ID, 0, 9, {
    waitMs: 1750,
    signal: abort.signal,
  });
  setTimeout(() => abort.abort(), 20);

  const result = await pending;
  assert.ok(
    performance.now() - startedAt < 500,
    "abort should end the wait promptly",
  );
  assert.deepEqual(result.rows, []);
});

test("System event batch binds its waiter to the HTTP response close", async () => {
  let observedSignal;
  let observedWaitMs;
  const conversations = {
    getRun() {
      return { state: "running" };
    },
    listEvents() {
      return [];
    },
    async waitForEventBatch(_ownerId, _runId, _cursor, _limit, options) {
      observedSignal = options.signal;
      observedWaitMs = options.waitMs;
      await new Promise((resolve) =>
        options.signal.addEventListener("abort", resolve, { once: true }),
      );
      return { run: { state: "running" }, rows: [] };
    },
  };
  const controller = new Rev4RunController(conversations, {});
  const responseStream = new EventEmitter();
  responseStream.destroyed = false;
  const pending = controller.eventBatch(
    RUN_ID,
    "0",
    { rev4Principal: { ownerId: OWNER_ID } },
    responseStream,
  );
  responseStream.emit("close");
  const result = await pending;

  assert.equal(observedSignal.aborted, true);
  assert.equal(observedWaitMs, 1750);
  assert.equal(responseStream.listenerCount("close"), 0);
  assert.equal(result.items.length, 0);
});

test("System active-run snapshot is owner-scoped and returns its persisted cursor", async (t) => {
  const previous = {
    dbPath: process.env.LOCAL_DB_PATH,
    encryptionRequired: process.env.LOCAL_DB_ENCRYPTION_REQUIRED,
    keyHex: process.env.LOCAL_DB_KEY_HEX,
    keyPath: process.env.LOCAL_DB_KEY_PATH,
  };
  const databasePath = path.resolve(
    process.cwd(),
    ".cache",
    "test-dbs",
    `rev4-active-run-${process.pid}-${crypto.randomUUID()}.db`,
  );
  fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  process.env.LOCAL_DB_PATH = databasePath;
  process.env.LOCAL_DB_ENCRYPTION_REQUIRED = "false";
  delete process.env.LOCAL_DB_KEY_HEX;
  delete process.env.LOCAL_DB_KEY_PATH;

  const { LocalDatabase } =
    await import("../apps/api/dist/local-data/database.js");
  const { Rev4ConversationRepository } =
    await import("../apps/api/dist/assistant-runtime/rev4-conversation.repository.js");
  const database = new LocalDatabase(databasePath);
  t.after(() => {
    database.db.close();
    for (const suffix of ["", "-wal", "-shm"]) {
      const filePath = `${databasePath}${suffix}`;
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    }
    if (previous.dbPath === undefined) delete process.env.LOCAL_DB_PATH;
    else process.env.LOCAL_DB_PATH = previous.dbPath;
    if (previous.encryptionRequired === undefined)
      delete process.env.LOCAL_DB_ENCRYPTION_REQUIRED;
    else process.env.LOCAL_DB_ENCRYPTION_REQUIRED = previous.encryptionRequired;
    if (previous.keyHex === undefined) delete process.env.LOCAL_DB_KEY_HEX;
    else process.env.LOCAL_DB_KEY_HEX = previous.keyHex;
    if (previous.keyPath === undefined) delete process.env.LOCAL_DB_KEY_PATH;
    else process.env.LOCAL_DB_KEY_PATH = previous.keyPath;
  });

  const repository = new Rev4ConversationRepository(database, undefined);
  const ownerId = crypto.randomUUID();
  const conversation = repository.createConversation(ownerId);
  assert.deepEqual(
    Rev4ConversationActiveRunResponseSchema.parse({
      activeRun: repository.getActiveRun(ownerId, conversation.id),
    }),
    { activeRun: null },
  );

  const run = repository.createRun({
    ownerId,
    deviceId: crypto.randomUUID(),
    conversationId: conversation.id,
    idempotencyKey: "resume-fixture",
    inputHash: crypto.randomUUID(),
    text: "resume fixture",
  }).run;
  const append = (seq, type, data) =>
    repository.appendEvent(run.id, {
      contractVersion: "r4-ipc/0.2",
      runId: run.id,
      epoch: run.epoch,
      seq,
      timestamp: new Date().toISOString(),
      type,
      data,
    });
  append(1, "run.state", { state: "accepted" });
  append(2, "run.state", { state: "running" });
  append(3, "text.delta", { text: "resume" });

  const responseValue = {
    activeRun: repository.getActiveRun(ownerId, conversation.id),
  };
  assert.deepEqual(
    Rev4ConversationActiveRunResponseSchema.parse(responseValue),
    {
      activeRun: {
        runId: run.id,
        state: "running",
        lastEventSequence: 3,
      },
    },
  );
  assert.throws(
    () => repository.getActiveRun(crypto.randomUUID(), conversation.id),
    /Conversation not found/u,
  );

  append(4, "run.state", { state: "completed" });
  assert.equal(repository.getActiveRun(ownerId, conversation.id), null);
});

test("Client replays only the bounded history prefix needed to rebuild text", async () => {
  const savedEvents = [
    event(1, "run.state", { state: "accepted" }),
    event(2, "run.state", { state: "running" }),
    event(3, "text.delta", { text: "ก่อน reload" }),
    event(4, "text.delta", { text: " และหลัง snapshot" }),
  ];
  const requested = [];
  const seen = [];
  const result = await replayRunEventBatches({
    runId: RUN_ID,
    throughSequence: 3,
    parseBatch: (value) => Rev4RunEventBatchSchema.safeParse(value),
    requestBatch(afterSequence) {
      requested.push(afterSequence);
      const items = savedEvents
        .filter((item) => item.seq > afterSequence)
        .slice(0, 2)
        .map((item) => ({ sequence: item.seq, event: item }));
      return Promise.resolve(
        response(
          batch(afterSequence, items, {
            hasMore: savedEvents.some(
              (item) => item.seq > (items.at(-1)?.sequence ?? afterSequence),
            ),
          }),
        ),
      );
    },
    onEvent: (item) => seen.push(item),
  });

  assert.equal(result, 3);
  assert.deepEqual(requested, [0, 2]);
  assert.deepEqual(
    seen.map((item) => item.seq),
    [1, 2, 3],
  );
  assert.equal(seen.at(-1).data.text, "ก่อน reload");
});

test("Client historical catch-up stops dispatching when cancellation arrives", async () => {
  const abort = new AbortController();
  const requested = [];
  const seen = [];
  const savedEvents = [
    event(1, "run.state", { state: "accepted" }),
    event(2, "text.delta", { text: "must not append after cancel" }),
  ];

  const cursor = await replayRunEventBatches({
    runId: RUN_ID,
    throughSequence: 2,
    signal: abort.signal,
    parseBatch: (value) => Rev4RunEventBatchSchema.safeParse(value),
    requestBatch(afterSequence) {
      requested.push(afterSequence);
      return Promise.resolve(
        response(
          batch(
            afterSequence,
            savedEvents.map((item) => ({ sequence: item.seq, event: item })),
          ),
        ),
      );
    },
    onEvent(item) {
      seen.push(item);
      abort.abort();
    },
  });

  assert.equal(cursor, 1);
  assert.deepEqual(requested, [0]);
  assert.deepEqual(
    seen.map((item) => item.seq),
    [1],
  );
});

test("Client historical catch-up rejects a missing event sequence", async () => {
  const events = [
    event(1, "run.state", { state: "accepted" }),
    event(3, "run.state", { state: "running" }),
  ];
  await assert.rejects(
    replayRunEventBatches({
      runId: RUN_ID,
      throughSequence: 3,
      parseBatch: (value) => Rev4RunEventBatchSchema.safeParse(value),
      requestBatch(afterSequence) {
        return Promise.resolve(
          response(
            batch(
              afterSequence,
              events.map((item) => ({ sequence: item.seq, event: item })),
              { hasMore: true },
            ),
          ),
        );
      },
      onEvent() {},
    }),
    /sequence gap/u,
  );
});

test("Shared event batch rejects an event from another run", () => {
  const wrongRun = {
    ...event(1, "text.delta", { text: "other run" }),
    runId: crypto.randomUUID(),
  };
  const parsed = Rev4RunEventBatchSchema.safeParse(
    batch(0, [{ sequence: 1, event: wrongRun }]),
  );
  assert.equal(parsed.success, false);
  assert.ok(parsed.error.issues.some((issue) => issue.path.at(-1) === "runId"));
});

test("Client historical catch-up rejects a wrong-run page before rendering any event", async () => {
  const seen = [];
  const items = [
    { sequence: 1, event: event(1, "text.delta", { text: "valid prefix" }) },
    {
      sequence: 2,
      event: {
        ...event(2, "text.delta", { text: "other run" }),
        runId: crypto.randomUUID(),
      },
    },
  ];
  await assert.rejects(
    replayRunEventBatches({
      runId: RUN_ID,
      throughSequence: 2,
      parseBatch: (value) => ({ success: true, data: value }),
      requestBatch: () => Promise.resolve(response(batch(0, items))),
      onEvent: (item) => seen.push(item),
    }),
    /invalid event binding/u,
  );
  assert.deepEqual(seen, []);
});

test("Client historical catch-up rejects an inner event sequence mismatch", async () => {
  const seen = [];
  await assert.rejects(
    replayRunEventBatches({
      runId: RUN_ID,
      throughSequence: 1,
      parseBatch: (value) => ({ success: true, data: value }),
      requestBatch: () =>
        Promise.resolve(
          response(
            batch(0, [
              {
                sequence: 1,
                event: event(2, "text.delta", { text: "mismatched sequence" }),
              },
            ]),
          ),
        ),
      onEvent: (item) => seen.push(item),
    }),
    /invalid event binding/u,
  );
  assert.deepEqual(seen, []);
});

test("Client event stream resumes after the recovered cursor", async () => {
  const resumed = [
    event(4, "text.final", { text: "คำตอบครบ" }),
    event(5, "run.state", { state: "completed" }),
  ];
  const requested = [];
  const seen = [];
  let complete = false;

  await consumeRunEventBatches({
    runId: RUN_ID,
    signal: new AbortController().signal,
    initialSequence: 3,
    parseBatch: (value) => Rev4RunEventBatchSchema.safeParse(value),
    requestBatch(afterSequence) {
      requested.push(afterSequence);
      return Promise.resolve(
        response(
          batch(
            afterSequence,
            resumed.map((item) => ({ sequence: item.seq, event: item })),
            { runTerminal: true },
          ),
        ),
      );
    },
    onEvent: (item) => seen.push(item),
    onComplete: () => {
      complete = true;
    },
    onError: (error) => {
      throw error;
    },
  });

  assert.deepEqual(requested, [3]);
  assert.deepEqual(
    seen.map((item) => item.seq),
    [4, 5],
  );
  assert.equal(complete, true);
});

test("Client event batches resume from the latest cursor after relay failure", async () => {
  const requested = [];
  const seen = [];
  let complete = false;
  let transientFailureReported = false;
  const firstPage = [
    { sequence: 1, event: event(1, "run.state", { state: "accepted" }) },
  ];
  const resumedPage = [
    { sequence: 2, event: event(2, "run.state", { state: "running" }) },
    {
      sequence: 3,
      event: event(3, "text.final", { text: "คำตอบหลัง reconnect" }),
    },
    { sequence: 4, event: event(4, "run.state", { state: "completed" }) },
  ];

  await consumeRunEventBatches({
    runId: RUN_ID,
    signal: new AbortController().signal,
    parseBatch: (value) => Rev4RunEventBatchSchema.safeParse(value),
    requestBatch(afterSequence) {
      requested.push(afterSequence);
      if (requested.length === 1) {
        return Promise.resolve(response(batch(afterSequence, firstPage)));
      }
      if (requested.length === 2) {
        transientFailureReported = true;
        throw new Error("fixture relay disconnected");
      }
      if (requested.length === 3) {
        return Promise.resolve(
          response(
            batch(afterSequence, resumedPage.slice(0, 2), {
              hasMore: true,
            }),
          ),
        );
      }
      return Promise.resolve(
        response(
          batch(afterSequence, resumedPage.slice(2), {
            runTerminal: true,
          }),
        ),
      );
    },
    onEvent: (item) => seen.push(item),
    onComplete: () => {
      complete = true;
    },
    onError: (error) => {
      throw error;
    },
  });

  assert.equal(transientFailureReported, true);
  assert.deepEqual(requested, [0, 1, 1, 3]);
  assert.deepEqual(
    seen.map((item) => item.seq),
    [1, 2, 3, 4],
  );
  assert.equal(complete, true);
});

test("Client cancellation interrupts retry backoff while the relay is offline", async () => {
  const abort = new AbortController();
  let requests = 0;
  let complete = false;
  let reportedError;
  const consume = consumeRunEventBatches({
    runId: RUN_ID,
    signal: abort.signal,
    parseBatch: (value) => Rev4RunEventBatchSchema.safeParse(value),
    requestBatch() {
      requests += 1;
      throw new Error("fixture relay remains offline");
    },
    onEvent() {},
    onComplete() {
      complete = true;
    },
    onError(error) {
      reportedError = error;
    },
  });
  setTimeout(() => abort.abort(), 10);
  await consume;

  assert.equal(requests, 1);
  assert.equal(complete, false);
  assert.equal(reportedError, undefined);
});

test("System rejects an event too large for one encrypted relay response", async () => {
  const oversized = [
    {
      sequence: 1,
      event: event(1, "text.final", { text: "ก".repeat(30_000) }),
    },
  ];
  const { controller } = apiRequest(oversized, "completed");
  await assert.rejects(
    controller.eventBatch(RUN_ID, "0", {
      rev4Principal: { ownerId: OWNER_ID },
    }),
    (error) => error?.getStatus?.() === 413,
  );
});

test("Client displays first text from a bounded batch before the run finishes", async () => {
  const accepted = event(1, "run.state", { state: "accepted" });
  const running = event(2, "run.state", { state: "running" });
  const firstText = event(3, "text.delta", { text: "ตอบทันที" });
  const laterText = event(4, "text.final", { text: "ตอบทันทีค่ะ" });
  const completed = event(5, "run.state", { state: "completed" });
  const abort = new AbortController();
  const seen = [];
  const requested = [];
  let complete = false;
  let streamError;
  let releaseAfterFirstText;

  const streaming = consumeRunEventBatches({
    runId: RUN_ID,
    signal: abort.signal,
    emptyBatchDelayMs: 0,
    parseBatch: (value) => Rev4RunEventBatchSchema.safeParse(value),
    requestBatch(afterSequence, signal) {
      requested.push(afterSequence);
      if (afterSequence === 0) {
        return Promise.resolve(
          response(
            batch(
              0,
              [
                { sequence: 1, event: accepted },
                { sequence: 2, event: running },
              ],
              { hasMore: true },
            ),
          ),
        );
      }
      if (afterSequence === 2) {
        return Promise.resolve(
          response(
            batch(2, [{ sequence: 3, event: firstText }], {
              hasMore: true,
            }),
          ),
        );
      }
      return new Promise((resolve) => {
        releaseAfterFirstText = () =>
          resolve(response(batch(3, [], { runTerminal: false })));
        signal.addEventListener("abort", releaseAfterFirstText, {
          once: true,
        });
      });
    },
    onEvent: (item) => seen.push(item),
    onComplete: () => {
      complete = true;
    },
    onError: (error) => {
      streamError = error;
    },
  });

  const deadline = Date.now() + 3_000;
  while (!seen.some((item) => item.type === "text.delta")) {
    if (Date.now() > deadline) throw new Error("first text was not delivered");
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.deepEqual(requested, [0, 2, 3]);
  assert.equal(seen.at(-1).data.text, "ตอบทันที");
  assert.equal(complete, false);
  assert.equal(streamError, undefined);

  abort.abort();
  releaseAfterFirstText?.();
  await streaming;

  assert.equal(
    seen.some((item) => item === laterText),
    false,
  );
  assert.equal(
    seen.some((item) => item === completed),
    false,
  );
});

test("Client marks completion only after receiving the persisted terminal event", async () => {
  const events = [
    event(1, "run.state", { state: "accepted" }),
    event(2, "run.state", { state: "running" }),
    event(3, "text.final", { text: "ครบแล้ว" }),
    event(4, "run.state", { state: "completed" }),
  ];
  const abort = new AbortController();
  let complete = false;
  const seen = [];
  const streaming = consumeRunEventBatches({
    runId: RUN_ID,
    signal: abort.signal,
    parseBatch: (value) => Rev4RunEventBatchSchema.safeParse(value),
    requestBatch(afterSequence) {
      const items = events
        .filter((item) => item.seq > afterSequence)
        .slice(0, 2)
        .map((item) => ({ sequence: item.seq, event: item }));
      const nextSequence = items.at(-1)?.sequence ?? afterSequence;
      return Promise.resolve(
        response(
          batch(afterSequence, items, {
            hasMore: events.some((item) => item.seq > nextSequence),
            runTerminal: true,
          }),
        ),
      );
    },
    onEvent: (item) => seen.push(item),
    onComplete: () => {
      complete = true;
      abort.abort();
    },
    onError: (error) => {
      throw error;
    },
  });

  await streaming;
  assert.equal(complete, true);
  assert.deepEqual(
    seen.map((item) => item.seq),
    [1, 2, 3, 4],
  );
});

test("Client ignores a batch response that arrives after cancellation", async () => {
  const abort = new AbortController();
  const seen = [];
  let completed = false;
  let streamError;
  let resolveBatch;
  const streaming = consumeRunEventBatches({
    runId: RUN_ID,
    signal: abort.signal,
    parseBatch: (value) => Rev4RunEventBatchSchema.safeParse(value),
    requestBatch() {
      return new Promise((resolve) => {
        resolveBatch = resolve;
      });
    },
    onEvent: (item) => seen.push(item),
    onComplete: () => {
      completed = true;
    },
    onError: (error) => {
      streamError = error;
    },
  });

  abort.abort();
  resolveBatch(
    response(
      batch(0, [
        { sequence: 1, event: event(1, "run.state", { state: "accepted" }) },
      ]),
    ),
  );
  await streaming;

  assert.deepEqual(seen, []);
  assert.equal(completed, false);
  assert.equal(streamError, undefined);
});

test("Client stops dispatching the current batch when an event handler cancels", async () => {
  const abort = new AbortController();
  const seen = [];
  let completed = false;
  const events = [
    event(1, "run.state", { state: "accepted" }),
    event(2, "run.state", { state: "running" }),
  ];

  await consumeRunEventBatches({
    runId: RUN_ID,
    signal: abort.signal,
    parseBatch: (value) => Rev4RunEventBatchSchema.safeParse(value),
    requestBatch(afterSequence) {
      const items = events.map((item) => ({
        sequence: item.seq,
        event: item,
      }));
      return Promise.resolve(
        response(
          batch(afterSequence, items, {
            hasMore: false,
            runTerminal: true,
          }),
        ),
      );
    },
    onEvent: (item) => {
      seen.push(item);
      abort.abort();
    },
    onComplete: () => {
      completed = true;
    },
    onError: (error) => {
      throw error;
    },
  });

  assert.deepEqual(
    seen.map((item) => item.seq),
    [1],
  );
  assert.equal(completed, false);
});
