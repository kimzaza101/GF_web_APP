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

const testDbDirectory = path.resolve(process.cwd(), ".cache", "test-dbs");
fs.mkdirSync(testDbDirectory, { recursive: true });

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
  repository.appendEvent(run.id, {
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
  repository.appendEvent(run.id, {
    contractVersion: "r4-ipc/0.2",
    runId: run.id,
    epoch: run.epoch,
    seq,
    timestamp: new Date().toISOString(),
    type: "text.final",
    data: { text },
  });
}

async function seedInterruptedRuns(databasePath) {
  process.env.LOCAL_DB_PATH = databasePath;
  process.env.LOCAL_DB_ENCRYPTION_REQUIRED = "false";
  delete process.env.LOCAL_DB_KEY_HEX;
  delete process.env.LOCAL_DB_KEY_PATH;

  const { LocalDatabase } = await loadApiModule(
    "apps/api/dist/local-data/database.js",
  );
  const { Rev4ConversationRepository } = await loadApiModule(
    "apps/api/dist/assistant-runtime/rev4-conversation.repository.js",
  );
  const database = new LocalDatabase(databasePath);
  const repository = new Rev4ConversationRepository(database, undefined);
  const ownerId = crypto.randomUUID();
  const deviceId = crypto.randomUUID();
  const makeRun = (label) => {
    const conversation = repository.createConversation(ownerId);
    return repository.createRun({
      ownerId,
      deviceId,
      conversationId: conversation.id,
      idempotencyKey: `process-recovery-${label}`,
      inputHash: crypto.randomUUID(),
      text: `fixture ${label}`,
    }).run;
  };

  const beforeFinal = makeRun("before-final");
  appendRunState(repository, beforeFinal, 1, "accepted");
  appendRunState(repository, beforeFinal, 2, "running");
  const pendingJti = crypto.randomUUID();
  database.db
    .prepare(
      `INSERT INTO rev4_tool_receipts (jti, run_id, request_hash, receipt_json, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(
      pendingJti,
      beforeFinal.id,
      `grant:${pendingJti}`,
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
    );

  const afterFinal = makeRun("after-final");
  appendRunState(repository, afterFinal, 1, "accepted");
  appendRunState(repository, afterFinal, 2, "running");
  appendFinalText(repository, afterFinal, 3, "persisted response");

  const afterResponseCompleted = makeRun("after-response-completed");
  appendRunState(repository, afterResponseCompleted, 1, "accepted");
  appendRunState(repository, afterResponseCompleted, 2, "running");
  appendFinalText(
    repository,
    afterResponseCompleted,
    3,
    "already completed response",
  );
  repository.appendEvent(afterResponseCompleted.id, {
    contractVersion: "r4-ipc/0.2",
    runId: afterResponseCompleted.id,
    epoch: afterResponseCompleted.epoch,
    seq: 4,
    timestamp: new Date().toISOString(),
    type: "response.completed",
    data: { messageId: afterResponseCompleted.userMessageId },
  });

  database.db.close();
  return {
    ownerId,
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
  { skip: process.platform !== "win32", timeout: 25000 },
  async (t) => {
    const projectRoot = process.cwd();
    const keyStorePath = path.join(
      projectRoot,
      ".local-data",
      "pc-system",
      `rev4-api-startup-keyring-${process.pid}-${crypto.randomUUID()}.dpapi`,
    );
    const databasePath = path.join(
      testDbDirectory,
      `rev4-api-production-startup-${process.pid}-${crypto.randomUUID()}.db`,
    );
    const relativeKeyStorePath = path.relative(projectRoot, keyStorePath);
    assert.equal(fs.existsSync(keyStorePath), false);
    t.after(() => {
      for (const suffix of ["", "-wal", "-shm"]) {
        const filePath = `${databasePath}${suffix}`;
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      }
      if (fs.existsSync(keyStorePath)) fs.unlinkSync(keyStorePath);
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
        LOCAL_DB_PATH: databasePath,
        LOCAL_DB_ENCRYPTION_REQUIRED: "false",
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
        "Production-mode API loaded the protected CurrentUser DPAPI key store before binding localhost, then returned healthy and ready against an isolated SQLite fixture.",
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
        LOCAL_DB_PATH: path.join(
          testDbDirectory,
          `rev4-missing-keyring-${process.pid}-${crypto.randomUUID()}.db`,
        ),
        LOCAL_DB_ENCRYPTION_REQUIRED: "false",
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
  { timeout: 35000 },
  async (t) => {
    const previousDatabasePath = process.env.LOCAL_DB_PATH;
    const previousEncryptionRequired = process.env.LOCAL_DB_ENCRYPTION_REQUIRED;
    const previousKeyHex = process.env.LOCAL_DB_KEY_HEX;
    const previousKeyPath = process.env.LOCAL_DB_KEY_PATH;
    const databasePath = path.join(
      testDbDirectory,
      `rev4-startup-recovery-${process.pid}-${crypto.randomUUID()}.db`,
    );
    let api;
    let apiOutput = "";

    try {
      const fixture = await seedInterruptedRuns(databasePath);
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
        LOCAL_DB_PATH: databasePath,
        LOCAL_DB_ENCRYPTION_REQUIRED: "false",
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

      const { LocalDatabase } = await loadApiModule(
        "apps/api/dist/local-data/database.js",
      );
      const { Rev4ConversationRepository } = await loadApiModule(
        "apps/api/dist/assistant-runtime/rev4-conversation.repository.js",
      );
      const recoveredDatabase = new LocalDatabase(databasePath);
      const repository = new Rev4ConversationRepository(
        recoveredDatabase,
        undefined,
      );

      try {
        const failed = repository.getRun(
          fixture.ownerId,
          fixture.runs.beforeFinal.id,
        );
        assert.equal(failed.state, "failed");
        assert.equal(failed.errorCode, "RUN_INTERRUPTED");
        const failedEvents = repository
          .listEvents(fixture.ownerId, failed.id, 0)
          .map(({ event }) => event);
        assert.equal(
          failedEvents.some((event) => event.type === "text.final"),
          false,
        );
        assert.equal(
          failedEvents.at(-1)?.type === "run.state" &&
            failedEvents.at(-1)?.data.state === "failed",
          true,
        );
        const retainedReceipt = recoveredDatabase.db
          .prepare(
            "SELECT receipt_json FROM rev4_tool_receipts WHERE jti = ? AND run_id = ?",
          )
          .get(fixture.pendingJti, failed.id);
        assert.ok(retainedReceipt);
        assert.equal(
          JSON.parse(retainedReceipt.receipt_json).entries[0].status,
          "pending",
        );

        const completedAfterText = repository.getRun(
          fixture.ownerId,
          fixture.runs.afterFinal.id,
        );
        assert.equal(completedAfterText.state, "completed");
        const afterTextEvents = repository
          .listEvents(fixture.ownerId, completedAfterText.id, 0)
          .map(({ event }) => event);
        assert.ok(
          afterTextEvents.some((event) => event.type === "response.completed"),
        );
        assert.equal(
          afterTextEvents.at(-1)?.type === "run.state" &&
            afterTextEvents.at(-1)?.data.state === "completed",
          true,
        );

        const completedAfterResponse = repository.getRun(
          fixture.ownerId,
          fixture.runs.afterResponseCompleted.id,
        );
        assert.equal(completedAfterResponse.state, "completed");
        const afterResponseEvents = repository
          .listEvents(fixture.ownerId, completedAfterResponse.id, 0)
          .map(({ event }) => event);
        assert.equal(
          afterResponseEvents.filter(
            (event) => event.type === "response.completed",
          ).length,
          1,
        );
        assert.equal(
          afterResponseEvents.at(-1)?.type === "run.state" &&
            afterResponseEvents.at(-1)?.data.state === "completed",
          true,
        );
      } finally {
        recoveredDatabase.db.close();
      }

      t.diagnostic(
        "API child process bound localhost and became ready; startup recovery terminalized 1 interrupted run, completed 2 persisted-final runs, and retained the pending receipt in the isolated SQLite fixture.",
      );
    } finally {
      if (api) await stopApi(api);
      for (const suffix of ["", "-wal", "-shm"]) {
        const filePath = `${databasePath}${suffix}`;
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      }
      if (previousDatabasePath === undefined) delete process.env.LOCAL_DB_PATH;
      else process.env.LOCAL_DB_PATH = previousDatabasePath;
      if (previousEncryptionRequired === undefined) {
        delete process.env.LOCAL_DB_ENCRYPTION_REQUIRED;
      } else {
        process.env.LOCAL_DB_ENCRYPTION_REQUIRED = previousEncryptionRequired;
      }
      if (previousKeyHex === undefined) delete process.env.LOCAL_DB_KEY_HEX;
      else process.env.LOCAL_DB_KEY_HEX = previousKeyHex;
      if (previousKeyPath === undefined) delete process.env.LOCAL_DB_KEY_PATH;
      else process.env.LOCAL_DB_KEY_PATH = previousKeyPath;
    }
  },
);
