import assert from "node:assert/strict";
import crypto from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { pgSkip, useTestOwners } from "./rev4-test-db.mjs";

const [ownerId] = useTestOwners(crypto.randomUUID());

async function getFreePort() {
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

function appendRunState(repository, run, seq, state) {
  return repository.appendEvent(run.id, {
    contractVersion: "r4-ipc/0.2",
    runId: run.id,
    epoch: run.epoch,
    seq,
    timestamp: new Date().toISOString(),
    type: "run.state",
    data: { state },
  });
}

function appendFinalText(repository, run, seq, text) {
  return repository.appendEvent(run.id, {
    contractVersion: "r4-ipc/0.2",
    runId: run.id,
    epoch: run.epoch,
    seq,
    timestamp: new Date().toISOString(),
    type: "text.final",
    data: { text },
  });
}

async function seedInterruptedRuns() {
  const { PostgresDatabase } = await loadApiModule(
    "apps/api/dist/local-data/postgres-database.js",
  );
  const { Rev4ConversationRepository } = await loadApiModule(
    "apps/api/dist/assistant-runtime/rev4-conversation.repository.js",
  );
  const database = PostgresDatabase.getInstance();
  const repository = new Rev4ConversationRepository(database, undefined);
  const deviceId = crypto.randomUUID();
  const makeRun = async (label) => {
    const conversation = await repository.createConversation(ownerId);
    const { run } = await repository.createRun({
      ownerId,
      deviceId,
      conversationId: conversation.id,
      idempotencyKey: `process-recovery-${label}-${crypto.randomUUID()}`,
      inputHash: crypto.randomBytes(32).toString("hex"),
      text: `fixture ${label}`,
    });
    return run;
  };

  const beforeFinal = await makeRun("before-final");
  await appendRunState(repository, beforeFinal, 1, "accepted");
  await appendRunState(repository, beforeFinal, 2, "running");
  const pendingJti = crypto.randomUUID();
  await database.run(
    `INSERT INTO rev4_tool_receipts (jti, run_id, request_hash, receipt_json, created_at)
     VALUES (?, ?, ?, ?, ?)`,
    [
      pendingJti,
      beforeFinal.id,
      crypto.createHash("sha256").update(pendingJti).digest("hex"),
      JSON.stringify({
        version: 3,
        entries: [
          {
            stepId: crypto.randomUUID(),
            requestHash: `request:${pendingJti}`,
            status: "pending",
            claimedAt: new Date().toISOString(),
          },
        ],
      }),
      new Date().toISOString(),
    ],
  );

  const afterFinal = await makeRun("after-final");
  await appendRunState(repository, afterFinal, 1, "accepted");
  await appendRunState(repository, afterFinal, 2, "running");
  await appendFinalText(repository, afterFinal, 3, "persisted response");

  const afterResponseCompleted = await makeRun("after-response-completed");
  await appendRunState(repository, afterResponseCompleted, 1, "accepted");
  await appendRunState(repository, afterResponseCompleted, 2, "running");
  await appendFinalText(
    repository,
    afterResponseCompleted,
    3,
    "already completed response",
  );
  await repository.appendEvent(afterResponseCompleted.id, {
    contractVersion: "r4-ipc/0.2",
    runId: afterResponseCompleted.id,
    epoch: afterResponseCompleted.epoch,
    seq: 4,
    timestamp: new Date().toISOString(),
    type: "response.completed",
    data: { messageId: afterResponseCompleted.userMessageId },
  });

  return {
    database,
    repository,
    runs: { beforeFinal, afterFinal, afterResponseCompleted },
    pendingJti,
  };
}

async function loadApiModule(relativePath) {
  const absolutePath = path.resolve(process.cwd(), relativePath);
  return import(pathToFileURL(absolutePath).href);
}

async function waitForReady(api, port, getOutput) {
  const deadline = Date.now() + 20000;
  let lastError;
  while (Date.now() < deadline) {
    if (api.exitCode !== null) {
      throw new Error(
        `API exited before readiness (code ${api.exitCode}). ${getOutput()}`,
      );
    }
    try {
      const health = await fetch(`http://127.0.0.1:${port}/health`, {
        signal: AbortSignal.timeout(500),
      });
      assert.equal(health.status, 200);
      const ready = await fetch(`http://127.0.0.1:${port}/ready`, {
        signal: AbortSignal.timeout(1000),
      });
      assert.equal(ready.status, 200);
      return;
    } catch (error) {
      lastError = error;
      await delay(150);
    }
  }
  throw new Error(
    `API did not become ready (${String(lastError)}). ${getOutput()}`,
  );
}

async function stopApi(api) {
  if (api.exitCode !== null) return;
  const exited = once(api, "exit");
  api.kill("SIGTERM");
  const graceful = await Promise.race([exited, delay(5000).then(() => null)]);
  if (graceful === null) {
    const forcedExit = once(api, "exit");
    api.kill("SIGKILL");
    await forcedExit;
  }
}

test(
  "production API passes key-store preflight and becomes ready with a usable CurrentUser DPAPI key store",
  {
    skip: process.platform !== "win32" ? "Windows DPAPI only" : pgSkip,
    timeout: 25000,
  },
  async (t) => {
    const projectRoot = process.cwd();
    const keyStorePath = path.join(
      projectRoot,
      ".local-data",
      "pc-system",
      `rev4-api-startup-keyring-${process.pid}-${crypto.randomUUID()}.dpapi`,
    );
    const relativeKeyStorePath = path.relative(projectRoot, keyStorePath);
    assert.equal(fs.existsSync(keyStorePath), false);
    // Folders this test creates would fail the local data ACL verifier.
    const createdDirectories = [
      path.dirname(keyStorePath),
      path.dirname(path.dirname(keyStorePath)),
    ].filter((directory) => !fs.existsSync(directory));
    t.after(() => {
      if (fs.existsSync(keyStorePath)) fs.unlinkSync(keyStorePath);
      for (const directory of createdDirectories) {
        if (fs.existsSync(directory)) fs.rmdirSync(directory);
      }
    });

    const keyStoreModule = await loadApiModule(
      "apps/api/dist/assistant-runtime/rev4-grant-key-store.js",
    );
    keyStoreModule.writeRev4GrantKeyring(
      keyStoreModule.createInitialRev4GrantKeyring(),
      projectRoot,
      { REV4_GRANT_KEY_STORE_PATH: relativeKeyStorePath },
    );

    const port = await getFreePort();
    const api = spawn(process.execPath, ["apps/api/dist/main.js"], {
      cwd: projectRoot,
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        WINDIR: process.env.WINDIR,
        TEMP: process.env.TEMP,
        TMP: process.env.TMP,
        NODE_ENV: "production",
        REV4_GRANT_KEY_STORE_PATH: relativeKeyStorePath,
        SYSTEM_DATA_BACKEND: "local",
        DATABASE_URL: process.env.DATABASE_URL,
        LOCAL_MEMORY_ENABLED: "false",
        LOCAL_VECTOR_MEMORY_ENABLED: "false",
        LOCAL_DOCUMENT_RAG_ENABLED: "false",
        LOCAL_FILE_STORAGE_ENABLED: "false",
        PORT: String(port),
        HOST: "127.0.0.1",
        ALLOWED_ORIGINS: "http://127.0.0.1:4200",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    for (const stream of [api.stdout, api.stderr]) {
      stream.setEncoding("utf8");
      stream.on("data", (chunk) => {
        output = `${output}${chunk}`.slice(-4000);
      });
    }

    try {
      await waitForReady(api, port, () => output);
      t.diagnostic(
        "Production-mode API loaded the protected CurrentUser DPAPI key store before binding localhost, then returned healthy and ready against the System Postgres.",
      );
    } finally {
      await stopApi(api);
    }
  },
);

test(
  "production API refuses to bind when its protected grant key store is unavailable",
  { timeout: 15000 },
  async () => {
    const port = await getFreePort();
    const missingKeyStorePath = path.join(
      process.cwd(),
      ".local-data",
      "pc-system",
      `rev4-missing-keyring-${process.pid}-${crypto.randomUUID()}.dpapi`,
    );
    assert.equal(fs.existsSync(missingKeyStorePath), false);

    let output = "";
    const api = spawn(process.execPath, ["apps/api/dist/main.js"], {
      cwd: process.cwd(),
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        WINDIR: process.env.WINDIR,
        TEMP: process.env.TEMP,
        TMP: process.env.TMP,
        NODE_ENV: "production",
        REV4_GRANT_KEY_STORE_PATH: path.relative(
          process.cwd(),
          missingKeyStorePath,
        ),
        SYSTEM_DATA_BACKEND: "local",

        PORT: String(port),
        HOST: "127.0.0.1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    for (const stream of [api.stdout, api.stderr]) {
      stream.setEncoding("utf8");
      stream.on("data", (chunk) => {
        output = `${output}${chunk}`.slice(-4000);
      });
    }

    const [exitCode] = await Promise.race([
      once(api, "exit"),
      delay(10000).then(() => {
        throw new Error(
          `Production API did not fail its key-store preflight. ${output}`,
        );
      }),
    ]);
    assert.notEqual(exitCode, 0);
    assert.match(output, /current-user DPAPI grant key store is unavailable/u);

    await assert.rejects(
      fetch(`http://127.0.0.1:${port}/health`, {
        signal: AbortSignal.timeout(500),
      }),
    );
  },
);

test(
  "API process startup recovers persisted Rev4 runs after binding its port",
  { skip: pgSkip, timeout: 35000 },
  async (t) => {
    let api;
    let apiOutput = "";

    try {
      const fixture = await seedInterruptedRuns();
      const { database, repository } = fixture;
      const port = await getFreePort();
      const inheritedEnvironment = process.env;
      const apiEnvironment = {
        PATH: inheritedEnvironment.PATH,
        SystemRoot: inheritedEnvironment.SystemRoot,
        WINDIR: inheritedEnvironment.WINDIR,
        TEMP: inheritedEnvironment.TEMP,
        TMP: inheritedEnvironment.TMP,
        NODE_ENV: "test",
        SYSTEM_DATA_BACKEND: "local",
        DATABASE_URL: inheritedEnvironment.DATABASE_URL,
        LOCAL_MEMORY_ENABLED: "false",
        LOCAL_VECTOR_MEMORY_ENABLED: "false",
        LOCAL_DOCUMENT_RAG_ENABLED: "false",
        LOCAL_FILE_STORAGE_ENABLED: "false",
        PORT: String(port),
        HOST: "127.0.0.1",
        ALLOWED_ORIGINS: "http://127.0.0.1:4200",
      };
      api = spawn(process.execPath, ["apps/api/dist/main.js"], {
        cwd: process.cwd(),
        env: apiEnvironment,
        stdio: ["ignore", "pipe", "pipe"],
      });
      for (const stream of [api.stdout, api.stderr]) {
        stream.setEncoding("utf8");
        stream.on("data", (chunk) => {
          apiOutput = `${apiOutput}${chunk}`.slice(-6000);
        });
      }

      await waitForReady(api, port, () => apiOutput);
      // Recovery runs right after the port binds; wait for its writes.
      const deadline = Date.now() + 10000;
      while (
        Date.now() < deadline &&
        (await repository.getRun(ownerId, fixture.runs.afterFinal.id)).state !==
          "completed"
      ) {
        await delay(100);
      }

      const failed = await repository.getRun(
        ownerId,
        fixture.runs.beforeFinal.id,
      );
      assert.equal(failed.state, "failed");
      assert.equal(failed.errorCode, "RUN_INTERRUPTED");
      const failedEvents = (
        await repository.listEvents(ownerId, failed.id, 0)
      ).map(({ event }) => event);
      assert.equal(
        failedEvents.some((event) => event.type === "text.final"),
        false,
      );
      assert.equal(
        failedEvents.at(-1)?.type === "run.state" &&
          failedEvents.at(-1)?.data.state === "failed",
        true,
      );
      const retainedReceipt = await database.get(
        "SELECT receipt_json FROM rev4_tool_receipts WHERE jti = ? AND run_id = ?",
        [fixture.pendingJti, failed.id],
      );
      assert.ok(retainedReceipt);
      assert.equal(
        JSON.parse(retainedReceipt.receipt_json).entries[0].status,
        "pending",
      );

      for (const run of [
        fixture.runs.afterFinal,
        fixture.runs.afterResponseCompleted,
      ]) {
        const completed = await repository.getRun(ownerId, run.id);
        assert.equal(completed.state, "completed");
        const events = (await repository.listEvents(ownerId, run.id, 0)).map(
          ({ event }) => event,
        );
        assert.equal(
          events.filter((event) => event.type === "response.completed").length,
          1,
        );
        assert.equal(
          events.at(-1)?.type === "run.state" &&
            events.at(-1)?.data.state === "completed",
          true,
        );
      }

      t.diagnostic(
        "API child process bound localhost and became ready; startup recovery terminalized the interrupted run, completed 2 persisted-final runs, and retained the pending receipt.",
      );
    } finally {
      if (api) await stopApi(api);
    }
  },
);
