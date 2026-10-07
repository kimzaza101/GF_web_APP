import assert from "node:assert/strict";
import test from "node:test";

const { TaskCreateSchema, TaskListQuerySchema, TaskPatchSchema, TaskSchema } =
  await import("../packages/contracts/dist/index.js");

test("TaskCreateSchema accepts valid task with date-only or timestamp or none", () => {
  // Date-only
  const withDate = TaskCreateSchema.safeParse({
    title: "ส่งงานวิจัย",
    description: "รายละเอียดงานวิจัย",
    priority: "high",
    due_date: "2026-10-15",
  });
  assert.equal(withDate.success, true);

  // Timestamp
  const withTime = TaskCreateSchema.safeParse({
    title: "ประชุมทีม",
    priority: "medium",
    due_at: "2026-10-15T09:00:00.000Z",
  });
  assert.equal(withTime.success, true);

  // Neither
  const withNeither = TaskCreateSchema.safeParse({
    title: "ซื้อของใช้",
    priority: "low",
  });
  assert.equal(withNeither.success, true);
});

test("TaskCreateSchema strictly rejects mutual exclusion violations (both date and timestamp)", () => {
  const invalid = TaskCreateSchema.safeParse({
    title: "งานซ้อน",
    due_date: "2026-10-15",
    due_at: "2026-10-15T09:00:00.000Z",
  });
  assert.equal(invalid.success, false);
});

test("TaskCreateSchema strictly rejects client-supplied ownership or server fields", () => {
  const rejected = TaskCreateSchema.safeParse({
    title: "พยายามแทรก ownership",
    user_id: "00000000-0000-0000-0000-000000000000",
  });
  assert.equal(rejected.success, false);

  const rejectedStatus = TaskCreateSchema.safeParse({
    title: "พยายามส่ง status ใน create",
    status: "done",
  });
  assert.equal(rejectedStatus.success, false);
});

test("TaskPatchSchema allows partial updates and validates mutual exclusion", () => {
  const validTitle = TaskPatchSchema.safeParse({ title: "ชื่อใหม่" });
  assert.equal(validTitle.success, true);

  const validStatus = TaskPatchSchema.safeParse({ status: "done" });
  assert.equal(validStatus.success, true);

  // Empty patch rejected
  const emptyPatch = TaskPatchSchema.safeParse({});
  assert.equal(emptyPatch.success, false);

  // Mutual exclusion
  const mutualConflict = TaskPatchSchema.safeParse({
    due_date: "2026-10-15",
    due_at: "2026-10-15T10:00:00.000Z",
  });
  assert.equal(mutualConflict.success, false);

  assert.equal(
    TaskPatchSchema.safeParse({
      title: "แก้แบบ optimistic",
      expected_version: 2,
    }).success,
    true,
  );
  assert.equal(
    TaskPatchSchema.safeParse({ expected_version: 2 }).success,
    false,
  );
});

test("TaskListQuerySchema validates status and priority filters", () => {
  assert.equal(TaskListQuerySchema.safeParse({}).success, true);
  assert.equal(TaskListQuerySchema.safeParse({ status: "todo" }).success, true);
  assert.equal(
    TaskListQuerySchema.safeParse({ priority: "high" }).success,
    true,
  );
  const paged = TaskListQuerySchema.safeParse({ limit: "25" });
  assert.equal(paged.success, true);
  if (paged.success) assert.equal(paged.data.limit, 25);
  assert.equal(
    TaskListQuerySchema.safeParse({ status: "invalid_status" }).success,
    false,
  );
});

test("TaskSchema verifies completion invariants", () => {
  const validDone = TaskSchema.safeParse({
    id: "e8ac0d49-6fb5-4f72-9c64-c9db1cb517af",
    user_id: "e8ac0d49-6fb5-4f72-9c64-c9db1cb517af",
    title: "งานเสร็จแล้ว",
    description: null,
    status: "done",
    priority: "medium",
    due_date: null,
    due_at: null,
    completed_at: "2026-10-07T08:00:00.000Z",
    version: 2,
    created_at: "2026-10-07T07:00:00.000Z",
    updated_at: "2026-10-07T08:00:00.000Z",
  });
  assert.equal(validDone.success, true);

  // Done without completed_at is invalid
  const invalidDone = TaskSchema.safeParse({
    id: "e8ac0d49-6fb5-4f72-9c64-c9db1cb517af",
    user_id: "e8ac0d49-6fb5-4f72-9c64-c9db1cb517af",
    title: "งานเสร็จแต่ไม่มี timestamp",
    description: null,
    status: "done",
    priority: "medium",
    due_date: null,
    due_at: null,
    completed_at: null,
    version: 2,
    created_at: "2026-10-07T07:00:00.000Z",
    updated_at: "2026-10-07T08:00:00.000Z",
  });
  assert.equal(invalidDone.success, false);

  // Open with completed_at is invalid
  const invalidOpen = TaskSchema.safeParse({
    id: "e8ac0d49-6fb5-4f72-9c64-c9db1cb517af",
    user_id: "e8ac0d49-6fb5-4f72-9c64-c9db1cb517af",
    title: "งานเปิดแต่มี timestamp เสร็จ",
    description: null,
    status: "todo",
    priority: "medium",
    due_date: null,
    due_at: null,
    completed_at: "2026-10-07T08:00:00.000Z",
    version: 1,
    created_at: "2026-10-07T07:00:00.000Z",
    updated_at: "2026-10-07T07:00:00.000Z",
  });
  assert.equal(invalidOpen.success, false);
});
