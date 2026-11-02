import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PostgresDatabase } from "../apps/api/dist/local-data/postgres-database.js";
import { TasksRepository } from "../apps/api/dist/local-data/tasks.repository.js";
import { EventsRepository } from "../apps/api/dist/local-data/events.repository.js";
import { NotesRepository } from "../apps/api/dist/local-data/notes.repository.js";
import { AgendaExecutor } from "../apps/api/dist/local-data/agenda-executor.js";
import { WriteToolExecutor } from "../apps/api/dist/local-data/write-tool-executor.js";
import { pgSkip, useTestOwners } from "./rev4-test-db.mjs";

const [ownerA, ownerB] = useTestOwners(randomUUID(), randomUUID());

test(
  "P09A: get_today_agenda produces zero database mutations and handles injection safely",
  { skip: pgSkip },
  async () => {
    const tasksRepo = new TasksRepository();
    const eventsRepo = new EventsRepository();
    const agendaExecutor = new AgendaExecutor();

    // Seed tasks including injection payload
    await tasksRepo.create(ownerA, {
      title: "Normal task for today",
      due_date: "2026-10-10",
    });
    await tasksRepo.create(ownerA, {
      title: "SQL injection payload '; DROP TABLE tasks; --",
      due_date: "2026-10-10",
    });

    await eventsRepo.create(ownerA, {
      title: "Morning review <script>alert('xss')</script>",
      start_at: "2026-10-10T09:00:00Z",
      end_at: "2026-10-10T10:00:00Z",
    });

    const countTasksBefore = await dbCount("tasks");
    const countEventsBefore = await dbCount("events");

    // Execute read-only agenda
    const agenda = await agendaExecutor.executeTodayAgenda({
      ownerId: ownerA,
      referenceNow: "2026-10-10T08:00:00Z",
      timezone: "Asia/Bangkok",
    });

    // Verify result contains items
    assert.ok(agenda.tasks.length >= 2);
    assert.ok(agenda.events.length >= 1);
    assert.ok(agenda.tasks.some((t) => t.title.includes("DROP TABLE")));

    // Assert ZERO mutations in database
    assert.equal(
      await dbCount("tasks"),
      countTasksBefore,
      "Tasks count must not change during agenda read",
    );
    assert.equal(
      await dbCount("events"),
      countEventsBefore,
      "Events count must not change during agenda read",
    );
  },
);

test(
  "P09B: WriteToolExecutor executes tasks.create with idempotency",
  { skip: pgSkip },
  async () => {
    const tasksRepo = new TasksRepository();
    const eventsRepo = new EventsRepository();
    const notesRepo = new NotesRepository();
    const executor = new WriteToolExecutor(tasksRepo, eventsRepo, notesRepo);

    const idempotencyKey = randomUUID();
    const res1 = await executor.execute(ownerA, "tasks.create", {
      title: "ประชุมทีม P09B",
      priority: "high",
      due_date: "2026-10-11",
      idempotency_key: idempotencyKey,
    });

    assert.equal(res1.action, "created");
    assert.ok(res1.entityId);
    assert.equal(res1.entity.title, "ประชุมทีม P09B");

    // Re-run with same idempotency key
    const res2 = await executor.execute(ownerA, "tasks.create", {
      title: "ประชุมทีม P09B",
      priority: "high",
      due_date: "2026-10-11",
      idempotency_key: idempotencyKey,
    });

    assert.equal(
      res2.entityId,
      res1.entityId,
      "Idempotent create must return same entity ID",
    );

    await assert.rejects(
      executor.execute(ownerA, "tasks.create", {
        title: "คนละ payload",
        priority: "high",
        due_date: "2026-10-11",
        idempotency_key: idempotencyKey,
      }),
      /IDEMPOTENCY_CONFLICT/,
    );
  },
);

test(
  "P09B: WriteToolExecutor executes tasks.complete and tasks.update with optimistic locking",
  { skip: pgSkip },
  async () => {
    const tasksRepo = new TasksRepository();
    const eventsRepo = new EventsRepository();
    const notesRepo = new NotesRepository();
    const executor = new WriteToolExecutor(tasksRepo, eventsRepo, notesRepo);

    const created = await executor.execute(ownerA, "tasks.create", {
      title: "งานทดสอบอัปเดต",
      priority: "low",
    });
    const taskId = created.entityId;

    // Update task title & priority
    const updated = await executor.execute(ownerA, "tasks.update", {
      id: taskId,
      expected_version: 1,
      patch: { title: "งานทดสอบอัปเดต (แก้ไขแล้ว)", priority: "high" },
    });
    assert.equal(updated.action, "updated");
    assert.equal(updated.entity.title, "งานทดสอบอัปเดต (แก้ไขแล้ว)");
    assert.equal(updated.entity.version, 2);

    // Complete task with expected_version = 2
    const completed = await executor.execute(ownerA, "tasks.complete", {
      id: taskId,
      expected_version: 2,
    });
    assert.equal(completed.action, "completed");
    assert.equal(completed.entity.status, "done");
    assert.ok(completed.entity.completed_at);

    // Stale expected_version throws VERSION_CONFLICT
    await assert.rejects(
      executor.execute(ownerA, "tasks.complete", {
        id: taskId,
        expected_version: 1, // Already at version 3
      }),
      /VERSION_CONFLICT/,
    );
  },
);

test(
  "P09B: WriteToolExecutor executes events.create and notes.create with owner isolation",
  { skip: pgSkip },
  async () => {
    const tasksRepo = new TasksRepository();
    const eventsRepo = new EventsRepository();
    const notesRepo = new NotesRepository();
    const executor = new WriteToolExecutor(tasksRepo, eventsRepo, notesRepo);

    // Create event for owner A
    const eventRes = await executor.execute(ownerA, "events.create", {
      title: "นัดหมายสำคัญ",
      start_at: "2026-10-12T10:00:00Z",
      end_at: "2026-10-12T11:00:00Z",
      location: "Online",
    });
    assert.equal(eventRes.action, "created");
    assert.ok(eventRes.entityId);

    // Create note for owner A
    const noteRes = await executor.execute(ownerA, "notes.create", {
      title: "บันทึกไอเดีย",
      content: "รายละเอียดไอเดียโครงการ",
    });
    assert.equal(noteRes.action, "created");
    assert.ok(noteRes.entityId);

    // Owner B cannot update owner A's note
    const patchOwnerB = await notesRepo.patch(
      ownerB,
      noteRes.entityId,
      { title: "พยายามแก้" },
      1,
    );
    assert.equal(
      patchOwnerB,
      null,
      "Owner B must not be able to patch owner A's note",
    );
  },
);

test(
  "P09B: write executor rejects implicit event times, invalid fields, and missing optimistic versions",
  { skip: pgSkip },
  async () => {
    const tasksRepo = new TasksRepository();
    const eventsRepo = new EventsRepository();
    const notesRepo = new NotesRepository();
    const executor = new WriteToolExecutor(tasksRepo, eventsRepo, notesRepo);

    const taskCountBefore = await dbCount("tasks");
    const eventCountBefore = await dbCount("events");

    await assert.rejects(
      executor.execute(ownerA, "events.create", { title: "ไม่มีเวลา" }),
      /Invalid arguments for events.create/,
    );
    await assert.rejects(
      executor.execute(ownerA, "events.create", {
        title: "เวลาย้อนกลับ",
        start_at: "2026-10-12T11:00:00+07:00",
        end_at: "2026-10-12T10:00:00+07:00",
      }),
      /Invalid arguments for events.create/,
    );
    await assert.rejects(
      executor.execute(ownerA, "tasks.create", {
        title: "priority ไม่ถูกต้อง",
        priority: "urgent",
      }),
      /Invalid arguments for tasks.create/,
    );
    await assert.rejects(
      executor.execute(ownerA, "tasks.create", {
        title: "ห้ามส่ง owner เอง",
        user_id: ownerB,
      }),
      /Invalid arguments for tasks.create/,
    );

    const task = await executor.execute(ownerA, "tasks.create", {
      title: "ต้องใช้ version",
    });
    await assert.rejects(
      executor.execute(ownerA, "tasks.complete", {
        id: task.entityId,
      }),
      /Invalid arguments for tasks.complete/,
    );

    assert.equal(await dbCount("events"), eventCountBefore);
    assert.equal(await dbCount("tasks"), taskCountBefore + 1);
    assert.equal(
      (await tasksRepo.getById(ownerA, task.entityId))?.status,
      "todo",
    );

    const openEndedEvent = await executor.execute(ownerA, "events.create", {
      title: "จบไม่ระบุ",
      start_at: "2026-10-12T10:00:00+07:00",
    });
    assert.equal(openEndedEvent.entity?.end_at, null);
    assert.ok(
      (
        await eventsRepo.getTodayEvents(
          ownerA,
          "2026-10-12T00:00:00+07:00",
          "2026-10-13T00:00:00+07:00",
        )
      ).some((event) => event.id === openEndedEvent.entityId),
      "Open-ended events should remain visible for their start date.",
    );
  },
);

async function dbCount(table) {
  const row = await PostgresDatabase.getInstance().get(
    `SELECT COUNT(*) AS cnt FROM ${table} WHERE user_id = ?`,
    [ownerA],
  );
  return Number(row.cnt);
}
