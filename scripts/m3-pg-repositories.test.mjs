// Live M3 check: ported repositories against a real Supabase Postgres with the
// M2 schema. Set DATABASE_URL (local stack: postgresql://postgres:postgres@127.0.0.1:<db port>/postgres).
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PostgresDatabase } from "../apps/api/dist/local-data/postgres-database.js";
import { TasksRepository } from "../apps/api/dist/local-data/tasks.repository.js";
import { EventsRepository } from "../apps/api/dist/local-data/events.repository.js";
import { NotesRepository } from "../apps/api/dist/local-data/notes.repository.js";
import { RemindersRepository } from "../apps/api/dist/local-data/reminders.repository.js";
import { ProfilesRepository } from "../apps/api/dist/local-data/profiles.repository.js";
import { PersonalMemoryPreferencesRepository } from "../apps/api/dist/local-data/personal-memory-preferences.repository.js";
import { Rev4GrantExecutionRepository } from "../apps/api/dist/assistant-runtime/rev4-grant-execution.repository.js";

const skip = process.env.DATABASE_URL ? false : "DATABASE_URL is not set";
const ownerA = randomUUID();
const ownerB = randomUUID();
let db;

test.before(async () => {
  if (skip) return;
  db = PostgresDatabase.getInstance();
  for (const id of [ownerA, ownerB]) {
    await db.run(
      "INSERT INTO auth.users (id, email, aud, role) VALUES (?, ?, 'authenticated', 'authenticated')",
      [id, `${id}@m3.test`],
    );
  }
});

test.after(async () => {
  if (skip) return;
  await db.run("DELETE FROM rev4_tool_receipts WHERE jti LIKE 'm3-%'");
  await db.run("DELETE FROM auth.users WHERE id IN (?, ?)", [ownerA, ownerB]);
  await db.close();
});

test("tasks: idempotent create, version conflict, isolation, today", { skip }, async () => {
  const tasks = new TasksRepository();
  const first = await tasks.create(ownerA, { title: "งานแรก", due_date: "2026-11-02" }, { key: "k1", hash: "a".repeat(64) });
  const again = await tasks.create(ownerA, { title: "งานแรก" }, { key: "k1", hash: "a".repeat(64) });
  assert.equal(again.id, first.id);
  await assert.rejects(tasks.create(ownerA, { title: "x" }, { key: "k1", hash: "b".repeat(64) }), /IDEMPOTENCY_CONFLICT/);
  assert.match(first.created_at, /^\d{4}-\d{2}-\d{2}T.*Z$/);
  assert.equal(first.due_date, "2026-11-02");

  const done = await tasks.patch(ownerA, first.id, { status: "done" }, 1);
  assert.equal(done.version, 2);
  assert.ok(done.completed_at);
  await assert.rejects(tasks.patch(ownerA, first.id, { title: "stale" }, 1), /VERSION_CONFLICT/);

  assert.equal(await tasks.getById(ownerB, first.id), null);
  assert.equal(await tasks.delete(ownerB, first.id), false);

  const due = await tasks.create(ownerA, { title: "ครบวันนี้", due_at: "2026-11-02T03:00:00.000Z" });
  const today = await tasks.getTodayTasks(ownerA, "2026-11-02");
  assert.deepEqual(today.map((t) => t.id), [due.id]);
  assert.equal((await tasks.list(ownerA, { limit: 10 })).length, 2);
  assert.equal(await tasks.delete(ownerA, first.id), true);
});

test("events: overlap and today window", { skip }, async () => {
  const events = new EventsRepository();
  const event = await events.create(ownerA, {
    title: "ประชุม",
    start_at: "2026-11-02T02:00:00.000Z",
    end_at: "2026-11-02T03:00:00.000Z",
  });
  const page = await events.listPage(ownerA, "2026-11-02T00:00:00.000Z", "2026-11-03T00:00:00.000Z", 10);
  assert.deepEqual(page.map((e) => e.id), [event.id]);
  const today = await events.getTodayEvents(ownerA, "2026-11-02T00:00:00.000Z", "2026-11-03T00:00:00.000Z");
  assert.equal(today.length, 1);
  assert.equal((await events.listPage(ownerB, "2026-11-02T00:00:00.000Z", "2026-11-03T00:00:00.000Z", 10)).length, 0);
});

test("notes: Thai substring search and wildcard escaping", { skip }, async () => {
  const notes = new NotesRepository();
  await notes.create(ownerA, { title: "สูตรอาหาร", content: "ต้มยำกุ้งน้ำข้น 100%" });
  await notes.create(ownerA, { title: null, content: "อื่น ๆ" });
  assert.equal((await notes.search(ownerA, "ยำกุ้ง")).length, 1);
  assert.equal((await notes.search(ownerA, "สูตร")).length, 1);
  assert.equal((await notes.search(ownerA, "%")).length, 1);
  assert.equal((await notes.search(ownerA, "_")).length, 0);
  assert.equal((await notes.search(ownerB, "ยำกุ้ง")).length, 0);
});

test("reminders, profile and Memory preferences", { skip }, async () => {
  const reminders = new RemindersRepository();
  const reminder = await reminders.create(ownerA, { title: "โทรหาแม่", remind_at: "2026-11-02T01:00:00.000Z" });
  assert.deepEqual((await reminders.listDue(ownerA, "2026-11-02T02:00:00.000Z")).map((r) => r.id), [reminder.id]);
  assert.equal((await reminders.markFired(ownerA, reminder.id)).status, "fired");

  const profile = await new ProfilesRepository().get(ownerA);
  assert.equal(profile?.id, ownerA);

  const preferences = new PersonalMemoryPreferencesRepository();
  assert.equal((await preferences.get(ownerA)).search_enabled, false);
});

test("grant ledger: replay, budget and atomic rollback", { skip }, async () => {
  const ledger = new Rev4GrantExecutionRepository();
  const tasks = new TasksRepository();
  const base = { runId: "run", grantHash: "g", toolBudget: 1, parseReceipt: (r) => r };

  const first = await ledger.executeBudgetedStep({ ...base, jti: "m3-a", stepId: "s1", requestHash: "r1", execute: () => ({ ok: 1 }) });
  assert.deepEqual(first, { receipt: { ok: 1 }, replayed: false });
  const replay = await ledger.executeBudgetedStep({ ...base, jti: "m3-a", stepId: "s1", requestHash: "r1", execute: () => assert.fail("re-ran") });
  assert.equal(replay.replayed, true);
  const over = await ledger.executeBudgetedStep({ ...base, jti: "m3-a", stepId: "s2", requestHash: "r2", execute: () => ({}) });
  assert.deepEqual(over, { rejected: "budget_exceeded" });

  // A failing step must roll back the business write made inside it.
  await assert.rejects(
    ledger.executeOnce({
      jti: "m3-b",
      requestHash: "r",
      parseReceipt: (r) => r,
      execute: async () => {
        await tasks.create(ownerB, { title: "must roll back" });
        throw new Error("boom");
      },
    }),
    /boom/,
  );
  assert.equal((await tasks.list(ownerB)).length, 0);

  // Concurrent claims of one grant are serialized: exactly one execution.
  let runs = 0;
  const results = await Promise.all(
    [1, 2, 3].map(() =>
      ledger.executeOnce({ jti: "m3-c", requestHash: "r", parseReceipt: (r) => r, execute: async () => ({ n: ++runs }) }),
    ),
  );
  assert.equal(runs, 1);
  assert.equal(results.filter((r) => r.replayed).length, 2);
});
