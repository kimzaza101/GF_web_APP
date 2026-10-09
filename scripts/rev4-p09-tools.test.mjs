import test from "node:test";
import assert from "node:assert/strict";
import { LocalDatabase } from "../apps/api/dist/local-data/database.js";
import { TasksRepository } from "../apps/api/dist/local-data/tasks.repository.js";
import { EventsRepository } from "../apps/api/dist/local-data/events.repository.js";
import { NotesRepository } from "../apps/api/dist/local-data/notes.repository.js";
import { AgendaExecutor } from "../apps/api/dist/local-data/agenda-executor.js";
import { WriteToolExecutor } from "../apps/api/dist/local-data/write-tool-executor.js";

const ownerA = "11111111-1111-4000-8000-111111111111";
const ownerB = "22222222-2222-4000-8000-222222222222";

test("P09A: get_today_agenda produces zero database mutations and handles injection safely", () => {
  const db = LocalDatabase.getInstance().db;
  const tasksRepo = new TasksRepository();
  const eventsRepo = new EventsRepository();
  const agendaExecutor = new AgendaExecutor();

  // Seed tasks including injection payload
  tasksRepo.create(ownerA, {
    title: "Normal task for today",
    due_date: "2026-10-10",
  });
  tasksRepo.create(ownerA, {
    title: "SQL injection payload '; DROP TABLE tasks; --",
    due_date: "2026-10-10",
  });

  eventsRepo.create(ownerA, {
    title: "Morning review <script>alert('xss')</script>",
    start_at: "2026-10-10T09:00:00Z",
    end_at: "2026-10-10T10:00:00Z",
  });

  const getTaskCount = () =>
    db.prepare("SELECT COUNT(*) as cnt FROM tasks").get().cnt;
  const getEventCount = () =>
    db.prepare("SELECT COUNT(*) as cnt FROM events").get().cnt;

  const countTasksBefore = getTaskCount();
  const countEventsBefore = getEventCount();

  // Execute read-only agenda
  const agenda = agendaExecutor.executeTodayAgenda({
    ownerId: ownerA,
    referenceNow: "2026-10-10T08:00:00Z",
    timezone: "Asia/Bangkok",
  });

  // Verify result contains items
  assert.ok(agenda.tasks.length >= 2);
  assert.ok(agenda.events.length >= 1);
  assert.ok(agenda.tasks.some((t) => t.title.includes("DROP TABLE")));

  // Assert ZERO mutations in database
  const countTasksAfter = getTaskCount();
  const countEventsAfter = getEventCount();
  assert.equal(countTasksAfter, countTasksBefore, "Tasks count must not change during agenda read");
  assert.equal(countEventsAfter, countEventsBefore, "Events count must not change during agenda read");
});

test("P09B: WriteToolExecutor executes tasks.create with idempotency", () => {
  const tasksRepo = new TasksRepository();
  const eventsRepo = new EventsRepository();
  const notesRepo = new NotesRepository();
  const executor = new WriteToolExecutor(tasksRepo, eventsRepo, notesRepo);

  const idempotencyKey = `p09b_task_${Date.now()}`;
  const res1 = executor.execute(ownerA, "tasks.create", {
    title: "ประชุมทีม P09B",
    priority: "high",
    due_date: "2026-10-11",
    idempotency_key: idempotencyKey,
  });

  assert.equal(res1.action, "created");
  assert.ok(res1.entityId);
  assert.equal(res1.entity.title, "ประชุมทีม P09B");

  // Re-run with same idempotency key
  const res2 = executor.execute(ownerA, "tasks.create", {
    title: "ประชุมทีม P09B",
    priority: "high",
    due_date: "2026-10-11",
    idempotency_key: idempotencyKey,
  });

  assert.equal(res2.entityId, res1.entityId, "Idempotent create must return same entity ID");
});

test("P09B: WriteToolExecutor executes tasks.complete and tasks.update with optimistic locking", () => {
  const tasksRepo = new TasksRepository();
  const eventsRepo = new EventsRepository();
  const notesRepo = new NotesRepository();
  const executor = new WriteToolExecutor(tasksRepo, eventsRepo, notesRepo);

  const created = executor.execute(ownerA, "tasks.create", {
    title: "งานทดสอบอัปเดต",
    priority: "low",
  });
  const taskId = created.entityId;

  // Update task title & priority
  const updated = executor.execute(ownerA, "tasks.update", {
    id: taskId,
    expected_version: 1,
    patch: { title: "งานทดสอบอัปเดต (แก้ไขแล้ว)", priority: "high" },
  });
  assert.equal(updated.action, "updated");
  assert.equal(updated.entity.title, "งานทดสอบอัปเดต (แก้ไขแล้ว)");
  assert.equal(updated.entity.version, 2);

  // Complete task with expected_version = 2
  const completed = executor.execute(ownerA, "tasks.complete", {
    id: taskId,
    expected_version: 2,
  });
  assert.equal(completed.action, "completed");
  assert.equal(completed.entity.status, "done");
  assert.ok(completed.entity.completed_at);

  // Stale expected_version throws VERSION_CONFLICT
  assert.throws(
    () =>
      executor.execute(ownerA, "tasks.complete", {
        id: taskId,
        expected_version: 1, // Already at version 3
      }),
    /VERSION_CONFLICT/,
  );
});

test("P09B: WriteToolExecutor executes events.create and notes.create with owner isolation", () => {
  const tasksRepo = new TasksRepository();
  const eventsRepo = new EventsRepository();
  const notesRepo = new NotesRepository();
  const executor = new WriteToolExecutor(tasksRepo, eventsRepo, notesRepo);

  // Create event for owner A
  const eventRes = executor.execute(ownerA, "events.create", {
    title: "นัดหมายสำคัญ",
    start_at: "2026-10-12T10:00:00Z",
    end_at: "2026-10-12T11:00:00Z",
    location: "Online",
  });
  assert.equal(eventRes.action, "created");
  assert.ok(eventRes.entityId);

  // Create note for owner A
  const noteRes = executor.execute(ownerA, "notes.create", {
    title: "บันทึกไอเดีย",
    content: "รายละเอียดไอเดียโครงการ",
  });
  assert.equal(noteRes.action, "created");
  assert.ok(noteRes.entityId);

  // Owner B cannot update owner A's note
  const patchOwnerB = notesRepo.patch(ownerB, noteRes.entityId, { title: "พยายามแก้" }, 1);
  assert.equal(patchOwnerB, null, "Owner B must not be able to patch owner A's note");
});
