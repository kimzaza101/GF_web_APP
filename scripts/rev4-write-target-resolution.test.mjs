import assert from "node:assert/strict";
import crypto from "node:crypto";
import test, { after } from "node:test";
import { useIsolatedRev4Database } from "./rev4-test-db.mjs";
import { routeIntent } from "../infra/home-ai-gateway/src/rev4/intent-router.mjs";

useIsolatedRev4Database("write-target-resolution");
process.env.LOCAL_AI_WRITE_TOOLS_ENABLED = "true";

const { LocalDatabase } =
  await import("../apps/api/dist/local-data/database.js");
const { TasksRepository } =
  await import("../apps/api/dist/local-data/tasks.repository.js");
const { EventsRepository } =
  await import("../apps/api/dist/local-data/events.repository.js");
const { NotesRepository } =
  await import("../apps/api/dist/local-data/notes.repository.js");
const { WriteToolExecutor } =
  await import("../apps/api/dist/local-data/write-tool-executor.js");
const { Rev4RunsService } =
  await import("../apps/api/dist/assistant-runtime/rev4-runs.service.js");
const { Rev4WriteConfirmationService } =
  await import("../apps/api/dist/assistant-runtime/rev4-write-confirmation.service.js");

const database = new LocalDatabase();
after(() => database.db.close());

function fixture() {
  const ownerId = crypto.randomUUID();
  const tasks = new TasksRepository(database);
  const events = new EventsRepository(database);
  const notes = new NotesRepository(database);
  const runs = new Rev4RunsService(
    undefined,
    undefined,
    undefined,
    undefined,
    tasks,
    events,
    notes,
  );
  const confirmations = new Rev4WriteConfirmationService(
    database,
    new WriteToolExecutor(tasks, events, notes),
  );
  const toolsFor = (text) => runs.getRequestedWriteTools(ownerId, text);
  const route = (text) => routeIntent(text, { allowedTools: toolsFor(text) });
  const stage = (toolName, args) =>
    confirmations.stageProposal({
      ownerId,
      runId: crypto.randomUUID(),
      conversationId: crypto.randomUUID(),
      stepId: crypto.randomUUID(),
      toolName,
      args,
    });
  const confirm = (proposal) =>
    confirmations.confirm(
      ownerId,
      proposal.conversationId,
      proposal.confirmationId,
      proposal.actionHash,
    );
  return { ownerId, tasks, events, notes, toolsFor, route, stage, confirm };
}

function makeOld(table, id) {
  database.db
    .prepare(`UPDATE ${table} SET created_at = ? WHERE id = ?`)
    .run("2020-01-01T00:00:00.000Z", id);
}

test("AI write proposals stay disabled unless the runtime explicitly enables them", () => {
  const f = fixture();
  try {
    for (const value of [undefined, "false", "TRUE"]) {
      if (value === undefined) delete process.env.LOCAL_AI_WRITE_TOOLS_ENABLED;
      else process.env.LOCAL_AI_WRITE_TOOLS_ENABLED = value;
      assert.deepEqual(
        f.toolsFor('create task "explicit opt-in required"'),
        [],
      );
    }
    process.env.LOCAL_AI_WRITE_TOOLS_ENABLED = "true";
    assert.equal(
      f.toolsFor('create task "explicit opt-in required"')[0].executorKey,
      "tasks.create",
    );
  } finally {
    process.env.LOCAL_AI_WRITE_TOOLS_ENABLED = "true";
  }
});

test("write targets search all owner tasks and complete the exact old title instead of a newer substring", () => {
  const f = fixture();
  const intended = f.tasks.create(f.ownerId, { title: "ส่งรายงานงบประมาณ" });
  makeOld("tasks", intended.id);
  const other = f.tasks.create(f.ownerId, { title: "รายงาน" });
  for (let i = 0; i < 49; i++)
    f.tasks.create(f.ownerId, { title: `filler-${i}` });
  const route = f.route('ช่วยทำเครื่องหมายงาน "ส่งรายงานงบประมาณ" เสร็จแล้ว');
  assert.equal(route.action, "tasks.complete");
  assert.equal(route.writeArguments.id, intended.id);
  const proposal = f.stage(route.action, route.writeArguments);
  assert.match(proposal.summary, /ส่งรายงานงบประมาณ/u);
  f.confirm(proposal);
  assert.equal(f.tasks.getById(f.ownerId, intended.id).status, "done");
  assert.equal(f.tasks.getById(f.ownerId, other.id).status, "todo");
});

test("write targets find old notes outside list pagination and events outside calendar windows", () => {
  const f = fixture();
  const note = f.notes.create(f.ownerId, {
    title: "สรุปโครงการเก่า",
    content: "original",
  });
  makeOld("notes", note.id);
  for (let i = 0; i < 51; i++)
    f.notes.create(f.ownerId, { title: `newer-${i}`, content: "filler" });
  const noteRoute = f.route(
    "ช่วยแก้ไขโน้ต “สรุปโครงการเก่า” เนื้อหาเป็น “ข้อมูลใหม่”",
  );
  assert.equal(noteRoute.writeArguments.id, note.id);
  f.confirm(f.stage(noteRoute.action, noteRoute.writeArguments));
  assert.equal(f.notes.getById(f.ownerId, note.id).content, "ข้อมูลใหม่");
  const event = f.events.create(f.ownerId, {
    title: "งานอนาคต",
    start_at: "2150-01-01T00:00:00.000Z",
    end_at: null,
  });
  const tool = f.toolsFor(
    'ช่วยแก้ไขนัดหมาย "งานอนาคต" เปลี่ยนชื่อเป็น "งานใหม่"',
  )[0];
  assert.equal(tool.argumentsSchema.properties.id.default, event.id);
});

test("confirming a note rename preserves the original body", () => {
  const f = fixture();
  const note = f.notes.create(f.ownerId, {
    title: "ของเก่า",
    content: "เนื้อหาเดิมที่ต้องเก็บไว้",
  });
  const route = f.route('แก้ไขโน้ต "ของเก่า" หัวข้อเป็น "หัวข้อใหม่"');
  assert.equal(route.action, "notes.update");
  assert.deepEqual(route.writeArguments.patch, { title: "หัวข้อใหม่" });
  const proposal = f.stage(route.action, route.writeArguments);
  assert.ok(proposal.summary.includes("ของเก่า"));
  assert.ok(proposal.summary.includes('title="หัวข้อใหม่"'));
  f.confirm(proposal);
  const updated = f.notes.getById(f.ownerId, note.id);
  assert.equal(updated.title, "หัวข้อใหม่");
  assert.equal(updated.content, "เนื้อหาเดิมที่ต้องเก็บไว้");
});

test("duplicate exact names and missing longer names fail closed without selecting a substring", () => {
  const f = fixture();
  f.tasks.create(f.ownerId, { title: "ชื่อซ้ำ" });
  f.tasks.create(f.ownerId, { title: "ชื่อซ้ำ" });
  f.tasks.create(f.ownerId, { title: "รายงาน" });
  for (const text of [
    'ช่วยทำเครื่องหมายงาน "ชื่อซ้ำ" เสร็จแล้ว',
    'ช่วยทำเครื่องหมายงาน "ส่งรายงานงบประมาณ" เสร็จแล้ว',
    "ช่วยทำเครื่องหมายงาน ส่งรายงานงบประมาณ เสร็จแล้ว",
  ]) {
    const tools = f.toolsFor(text);
    assert.equal(tools[0].argumentsSchema.properties.id.default, undefined);
    assert.equal(f.route(text).intent, "write_clarification");
  }
  assert.equal(
    database.db
      .prepare(
        "SELECT COUNT(*) AS n FROM rev4_write_confirmations WHERE owner_id = ?",
      )
      .get(f.ownerId).n,
    0,
  );
});

test("target names and UUIDs in patch values cannot choose or change the target", () => {
  const f = fixture();
  const intended = f.tasks.create(f.ownerId, { title: "แผนหลัก" });
  const other = f.tasks.create(f.ownerId, { title: "แผนรอง" });
  const renamed = f.route('ช่วยแก้ไขงาน แผนหลัก เปลี่ยนชื่อเป็น "แผนรอง"');
  assert.equal(renamed.writeArguments.id, intended.id);
  assert.equal(renamed.writeArguments.patch.title, "แผนรอง");
  const noTarget = f.toolsFor(
    'ช่วยแก้ไขงาน ไม่พบชื่อนี้ เปลี่ยนชื่อเป็น "แผนรอง"',
  )[0];
  assert.equal(noTarget.argumentsSchema.properties.id.default, undefined);
  const uuidPatch = f.toolsFor(
    `ช่วยแก้ไขงาน "แผนหลัก" รายละเอียดเป็น "${other.id}"`,
  )[0];
  assert.equal(uuidPatch.argumentsSchema.properties.id.default, intended.id);
  const apostrophe = f.tasks.create(f.ownerId, { title: "Don't forget" });
  assert.equal(
    f.toolsFor('complete task "Don\'t forget"')[0].argumentsSchema.properties.id
      .default,
    apostrophe.id,
  );
  assert.equal(
    f.toolsFor("complete task 'Don't forget'")[0].argumentsSchema.properties.id
      .default,
    apostrophe.id,
  );
});

test("UUID resolution is owner scoped and preserves explicitly requested stale versions", () => {
  const f = fixture();
  const task = f.tasks.create(f.ownerId, { title: "Versioned" });
  f.tasks.patch(f.ownerId, task.id, { priority: "high" }, 1);
  const route = f.route(
    `ช่วยแก้ไขงาน ${task.id} เวอร์ชัน 1 เปลี่ยนชื่อเป็น "new"`,
  );
  assert.equal(route.writeArguments.id, task.id);
  assert.equal(route.writeArguments.expected_version, 1);
  const proposal = f.stage(route.action, route.writeArguments);
  assert.throws(() => f.confirm(proposal), /ข้อมูลเป้าหมายถูกแก้ไข/u);
  assert.equal(f.tasks.getById(f.ownerId, task.id).title, "Versioned");
  const foreign = f.tasks.create(crypto.randomUUID(), { title: "Foreign" });
  const unknown = crypto.randomUUID();
  for (const id of [foreign.id, unknown]) {
    const text = `ช่วยแก้ไขงาน ${id} เวอร์ชัน 1 เปลี่ยนชื่อเป็น "new"`;
    assert.equal(
      f.toolsFor(text)[0].argumentsSchema.properties.id.default,
      undefined,
    );
    assert.equal(f.route(text).intent, "write_clarification");
  }
});

test("confirmation summaries show the actual owner record title and patch values for every update domain", () => {
  const f = fixture();
  const task = f.tasks.create(f.ownerId, { title: "งานจริง" });
  const event = f.events.create(f.ownerId, {
    title: "นัดจริง",
    start_at: "2026-10-20T00:00:00.000Z",
    end_at: null,
  });
  const note = f.notes.create(f.ownerId, { title: "โน้ตจริง", content: "old" });
  const cases = [
    ["tasks.update", task, { title: "ชื่อใหม่", priority: "high" }],
    ["events.update", event, { location: "ห้องใหม่" }],
    ["notes.update", note, { title: "ชื่อโน้ตใหม่", content: "เนื้อหาใหม่" }],
  ];
  for (const [tool, target, patch] of cases) {
    const proposal = f.stage(tool, {
      id: target.id,
      expected_version: 1,
      patch,
    });
    assert.ok(proposal.summary.includes(target.title));
    for (const [key, value] of Object.entries(patch)) {
      assert.ok(proposal.summary.includes(`${key}=`));
      assert.ok(proposal.summary.includes(value));
    }
    assert.ok(proposal.summary.length <= 500);
  }
  const long = f.stage("notes.update", {
    id: note.id,
    expected_version: 1,
    patch: { title: "new", content: "รายละเอียด".repeat(300) },
  });
  assert.ok(long.summary.includes('title="new"'));
  assert.match(long.summary, /content=.*…/u);
  assert.ok(long.summary.length <= 500);
});
