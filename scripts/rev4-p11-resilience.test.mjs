import assert from "node:assert/strict";
import { Worker } from "node:worker_threads";
import test from "node:test";
import { LocalDatabase } from "../apps/api/dist/local-data/database.js";
import { TasksRepository } from "../apps/api/dist/local-data/tasks.repository.js";
import { useIsolatedRev4Database } from "./rev4-test-db.mjs";

useIsolatedRev4Database("p11-resilience");

test("P11: SQLite WAL mode, foreign keys, and integrity verification", () => {
  const db = LocalDatabase.getInstance().db;

  assert.equal(db.prepare("PRAGMA journal_mode").get().journal_mode, "wal");
  assert.equal(db.prepare("PRAGMA foreign_keys").get().foreign_keys, 1);
  assert.equal(
    db.prepare("PRAGMA integrity_check").get().integrity_check,
    "ok",
  );
});

test("P11: independent SQLite connections commit concurrent writes under WAL", async () => {
  const testUser = "cccc0001-0000-4000-8000-000000000001";
  LocalDatabase.getInstance();

  const workerCount = 8;
  const writesPerWorker = 10;
  const workers = Array.from(
    { length: workerCount },
    (_, workerId) =>
      new Worker(
        new URL("./rev4-sqlite-concurrent-writer.mjs", import.meta.url),
        {
          workerData: { workerId, writesPerWorker, ownerId: testUser },
        },
      ),
  );
  const waitForMessage = (worker, expectedType) =>
    new Promise((resolve, reject) => {
      const onMessage = (message) => {
        if (message.type === "failed") {
          worker.off("message", onMessage);
          reject(new Error(message.error));
        } else if (message.type === expectedType) {
          worker.off("message", onMessage);
          resolve(message);
        }
      };
      worker.on("message", onMessage);
      worker.once("error", reject);
    });

  const readiness = workers.map((worker) => waitForMessage(worker, "ready"));
  const results = workers.map((worker) => waitForMessage(worker, "written"));
  const exits = workers.map(
    (worker) =>
      new Promise((resolve, reject) => {
        worker.once("error", reject);
        worker.once("exit", (code) => {
          if (code === 0) resolve();
          else
            reject(new Error(`SQLite writer worker exited with code ${code}.`));
        });
      }),
  );

  try {
    await Promise.all(readiness);
    for (const worker of workers) worker.postMessage({ type: "start" });

    const written = await Promise.all(results);
    assert.deepEqual(
      written.map((result) => result.count),
      Array(workerCount).fill(writesPerWorker),
    );
    await Promise.all(exits);

    const tasks = new TasksRepository().list(testUser, { limit: 100 });
    assert.equal(tasks.length, workerCount * writesPerWorker);
    assert.equal(
      new Set(tasks.map((task) => task.id)).size,
      workerCount * writesPerWorker,
    );
    assert.equal(
      LocalDatabase.getInstance().db.prepare("PRAGMA integrity_check").get()
        .integrity_check,
      "ok",
    );
  } finally {
    for (const worker of workers) await worker.terminate();
  }
});
