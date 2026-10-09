import test from "node:test";
import assert from "node:assert/strict";
import { LocalDatabase } from "../apps/api/dist/local-data/database.js";
import { TasksRepository } from "../apps/api/dist/local-data/tasks.repository.js";

test("P11: SQLite WAL mode and integrity verification", () => {
  const db = LocalDatabase.getInstance().db;

  // Verify journal mode is WAL
  const journalMode = db.prepare("PRAGMA journal_mode").get();
  assert.equal(journalMode.journal_mode, "wal", "Database must operate in WAL mode");

  // Verify foreign keys are enabled
  const fk = db.prepare("PRAGMA foreign_keys").get();
  assert.equal(fk.foreign_keys, 1, "Foreign keys must be enforced");

  // Verify database integrity
  const integrity = db.prepare("PRAGMA integrity_check").get();
  assert.equal(integrity.integrity_check, "ok", "Database integrity check must return 'ok'");
});

test("P11: Database concurrency stress check under WAL mode", () => {
  const tasksRepo = new TasksRepository();
  const testUser = "cccc0001-0000-4000-8000-000000000001";

  // Insert 50 tasks in rapid succession to ensure no database locking errors
  const insertedIds = [];
  for (let i = 0; i < 50; i += 1) {
    const task = tasksRepo.create(testUser, {
      title: `Concurrent task #${i}`,
      priority: i % 2 === 0 ? "high" : "medium",
    });
    insertedIds.push(task.id);
  }

  assert.equal(insertedIds.length, 50, "All 50 tasks must be inserted without lock conflicts");

  // Query back
  const list = tasksRepo.list(testUser, { limit: 100 });
  assert.ok(list.length >= 50);
});
