import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createGatewayApp } from "../src/app.mjs";
import { loadConfig } from "../src/config.mjs";
import { FakeSystemPort, FakeModelProvider } from "../src/rev4/index.mjs";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
);
const agendaFixturePath = path.join(
  repoRoot,
  "packages/contracts/schemas/rev4/fixtures/agenda-read-01.json",
);

test("Rev4 Gateway Endpoints: POST /internal/rev4/runs streams NDJSON events and handles cancellation", async () => {
  const secret = "test-rev4-secret-token";
  const fakeSystem = new FakeSystemPort();
  const fakeModel = new FakeModelProvider({
    tokens: ["สวัสดีค่ะ ", "วันนี้มีนัดหมาย ", "2 รายการค่ะ"],
  });

  const config = loadConfig({
    GATEWAY_TOKEN: secret,
    PORT: "0",
  });

  const { server } = createGatewayApp(config, {
    systemPort: fakeSystem,
    modelProvider: fakeModel,
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Missing auth
    const unauthRes = await fetch(`${baseUrl}/internal/rev4/runs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ coreInput: {}, grant: {} }),
    });
    assert.equal(unauthRes.status, 401);

    const fixture = JSON.parse(fs.readFileSync(agendaFixturePath, "utf8"));
    const { coreInput, grant } = fixture;
    const runId = coreInput.runId;

    const runRes = await fetch(`${baseUrl}/internal/rev4/runs`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${secret}`,
      },
      body: JSON.stringify({ coreInput, grant }),
    });

    assert.equal(runRes.status, 200);
    assert.ok(
      runRes.headers.get("content-type").includes("application/x-ndjson"),
    );

    const text = await runRes.text();
    const lines = text.trim().split("\n").filter(Boolean);
    const events = lines.map((l) => JSON.parse(l));

    assert.ok(events.length >= 3);
    assert.equal(events[0].type, "run.state");
    assert.equal(events[0].data.state, "accepted");
    assert.equal(events[events.length - 1].type, "run.state");
    assert.equal(events[events.length - 1].data.state, "completed");

    const callsBeforeControl = fakeSystem.calls.length;
    const controlCoreInput = structuredClone(coreInput);
    controlCoreInput.input.text = "หยุด";
    const controlRes = await fetch(`${baseUrl}/internal/rev4/runs`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${secret}`,
      },
      body: JSON.stringify({ coreInput: controlCoreInput, grant }),
    });
    assert.equal(controlRes.status, 200);
    const controlLines = (await controlRes.text())
      .trim()
      .split("\n")
      .filter(Boolean);
    const controlEvents = controlLines.map((line) => JSON.parse(line));
    assert.deepEqual(
      controlEvents.slice(-2).map((event) => [event.type, event.data]),
      [
        ["run.error", { code: "TOOL_NOT_ALLOWED", retryable: false }],
        ["run.state", { state: "failed" }],
      ],
    );
    assert.equal(
      fakeSystem.calls.length,
      callsBeforeControl,
      "system-control intent must not invoke SystemPort side effects",
    );

    // 3. Cancel endpoint (idempotent when run not active)
    const cancelRes = await fetch(
      `${baseUrl}/internal/rev4/runs/${runId}/cancel`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${secret}`,
        },
      },
    );
    assert.equal(cancelRes.status, 200);
    const cancelJson = await cancelRes.json();
    assert.equal(cancelJson.ok, true);
    assert.equal(cancelJson.cancelled, false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("Rev4 streaming runs obey the shared inference limit and keep cancelled IDs reserved until completion", async () => {
  const secret = "test-rev4-concurrency-secret";
  const firstStarted = deferred();
  const secondStarted = deferred();
  const firstRelease = deferred();
  const secondRelease = deferred();
  const receivedSignals = [];
  let runCalls = 0;
  const coreRunner = {
    async run(coreInput, _grant, { signal, onEvent }) {
      const call = runCalls++;
      receivedSignals.push(signal);
      onEvent({
        runId: coreInput.runId,
        seq: 1,
        type: "run.state",
        data: { state: "running" },
      });
      if (call === 0) {
        firstStarted.resolve();
        await firstRelease.promise;
      } else if (call === 1) {
        secondStarted.resolve();
        await secondRelease.promise;
      }
      return { events: [], state: "completed" };
    },
  };
  const config = loadConfig({
    GATEWAY_TOKEN: secret,
    PORT: "0",
    MAX_CONCURRENT_REQUESTS: "2",
  });
  const { server } = createGatewayApp(config, { coreRunner });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const fixture = JSON.parse(fs.readFileSync(agendaFixturePath, "utf8"));
  const { coreInput, grant } = fixture;
  const postRun = (input, runGrant) =>
    fetch(`${baseUrl}/internal/rev4/runs`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${secret}`,
      },
      body: JSON.stringify({ coreInput: input, grant: runGrant }),
    });
  const cloneWithFreshIds = () => {
    const input = structuredClone(coreInput);
    const runGrant = structuredClone(grant);
    input.runId = crypto.randomUUID();
    input.requestId = crypto.randomUUID();
    input.messageId = crypto.randomUUID();
    input.conversationId = crypto.randomUUID();
    runGrant.runId = input.runId;
    runGrant.requestId = input.requestId;
    return { input, runGrant };
  };

  let stage = "start first run";
  try {
    const firstResponse = await postRun(coreInput, grant);
    assert.equal(firstResponse.status, 200);
    await withTimeout(firstStarted.promise, stage);

    stage = "reject duplicate run";
    const duplicateResponse = await postRun(coreInput, grant);
    assert.equal(duplicateResponse.status, 429);
    assert.equal(duplicateResponse.headers.get("retry-after"), "3");
    assert.deepEqual(await duplicateResponse.json(), {
      error: {
        code: "BUSY",
        message: "Gateway is already processing this run.",
      },
    });
    assert.equal(runCalls, 1, "a duplicate active run must not execute twice");

    stage = "cancel active run";
    const cancelResponse = await fetch(
      `${baseUrl}/internal/rev4/runs/${coreInput.runId}/cancel`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${secret}` },
      },
    );
    assert.equal(cancelResponse.status, 200);
    assert.deepEqual(await cancelResponse.json(), {
      ok: true,
      cancelled: true,
      runId: coreInput.runId,
    });
    assert.equal(receivedSignals[0].aborted, true);

    stage = "reject cancelled duplicate";
    const cancelledDuplicate = await postRun(coreInput, grant);
    assert.equal(cancelledDuplicate.status, 429);
    assert.equal(runCalls, 1, "a cancelled but unresolved run keeps its ID");

    stage = "start second run";
    const secondRun = cloneWithFreshIds();
    const secondResponse = await postRun(secondRun.input, secondRun.runGrant);
    assert.equal(secondResponse.status, 200);
    await withTimeout(secondStarted.promise, stage);

    stage = "reject over-limit run";
    const thirdRun = cloneWithFreshIds();
    const overLimitResponse = await postRun(thirdRun.input, thirdRun.runGrant);
    assert.equal(overLimitResponse.status, 429);
    assert.equal(overLimitResponse.headers.get("retry-after"), "3");
    assert.equal(
      runCalls,
      2,
      "the configured shared limit bounds live Core runs",
    );

    stage = "release and drain runs";
    firstRelease.resolve();
    secondRelease.resolve();
    await Promise.all([firstResponse.text(), secondResponse.text()]);

    stage = "reuse released capacity";
    const afterRelease = await postRun(coreInput, grant);
    assert.equal(afterRelease.status, 200);
    await afterRelease.text();
    assert.equal(
      runCalls,
      3,
      "finished Core runs release their capacity and ID",
    );
  } finally {
    firstRelease.resolve();
    secondRelease.resolve();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function withTimeout(promise, stage, timeoutMs = 5000) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`Timed out while attempting to ${stage}.`)),
        timeoutMs,
      );
    }),
  ]).finally(() => clearTimeout(timer));
}
