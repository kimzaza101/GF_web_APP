import assert from "node:assert/strict";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = process.env.SUPABASE_URL ?? "http://127.0.0.1:54321";
const PUBLISHABLE_KEY =
  process.env.SUPABASE_PUBLISHABLE_KEY ??
  "sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH";
const MAILPIT_URL = "http://127.0.0.1:54324";

const { TaskController } =
  await import("../apps/api/dist/tasks/task.controller.js");
const { SupabaseRequestAuthenticator } =
  await import("../apps/api/dist/auth/supabase-request-authenticator.js");

const testKey = PUBLISHABLE_KEY;
process.env.SUPABASE_URL = SUPABASE_URL;
process.env.SUPABASE_PUBLISHABLE_KEY = testKey;

const supabase = createClient(SUPABASE_URL, testKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function getConfirmationLinkFromMailpit(email) {
  const res = await fetch(`${MAILPIT_URL}/api/v1/messages`);
  const data = await res.json();
  const msg = data.messages.find((m) =>
    m.To.some((recipient) => recipient.Address === email),
  );
  if (!msg) throw new Error(`No email found for ${email}`);

  const detailRes = await fetch(`${MAILPIT_URL}/api/v1/message/${msg.ID}`);
  const detail = await detailRes.json();
  const body = detail.Text || detail.HTML || "";

  const match = body.match(/https?:\/\/[^\s"']+/);
  if (!match) throw new Error(`No confirmation link in email for ${email}`);
  return match[0];
}

async function confirmEmailViaLink(link) {
  const url = new URL(link);
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") ?? "signup";

  if (tokenHash) {
    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: type,
    });
    if (error) throw error;
  } else {
    const res = await fetch(link, { redirect: "manual" });
    if (res.status >= 400) {
      throw new Error(`Failed to confirm email via link: ${res.status}`);
    }
  }
}

test("Live G03: Tasks Schema, Invariants, RLS Isolation, and NestJS API CRUD", async () => {
  const timestamp = Date.now();
  const password = "StrongPassword123!@#";

  const emailA = `task_user_a_${timestamp}@example.test`;
  const emailB = `task_user_b_${timestamp}@example.test`;

  // 1. Setup User A
  const { error: errA } = await supabase.auth.signUp({
    email: emailA,
    password,
    options: { data: { display_name: "Alice Tasks" } },
  });
  assert.equal(errA, null, `SignUp A error: ${errA?.message}`);
  const linkA = await getConfirmationLinkFromMailpit(emailA);
  await confirmEmailViaLink(linkA);

  // 2. Setup User B
  const { error: errB } = await supabase.auth.signUp({
    email: emailB,
    password,
    options: { data: { display_name: "Bob Tasks" } },
  });
  assert.equal(errB, null, `SignUp B error: ${errB?.message}`);
  const linkB = await getConfirmationLinkFromMailpit(emailB);
  await confirmEmailViaLink(linkB);

  // 3. Login User A & User B
  const clientA = createClient(SUPABASE_URL, testKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: signInA } = await clientA.auth.signInWithPassword({
    email: emailA,
    password,
  });
  const tokenA = signInA.session.access_token;
  const userAId = signInA.user.id;

  const clientB = createClient(SUPABASE_URL, testKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: signInB } = await clientB.auth.signInWithPassword({
    email: emailB,
    password,
  });
  const tokenB = signInB.session.access_token;
  const userBId = signInB.user.id;

  // 4. Authenticate through NestJS authenticator
  const authenticator = new SupabaseRequestAuthenticator();
  await assert.rejects(authenticator.authenticate(undefined), { status: 401 });
  const authContextA = await authenticator.authenticate(`Bearer ${tokenA}`);
  const authContextB = await authenticator.authenticate(`Bearer ${tokenB}`);

  const taskController = new TaskController();

  // 5. User A creates 3 tasks
  const task1 = await taskController.createTask(
    {
      headers: { "idempotency-key": `g03-create-${timestamp}` },
      authUser: authContextA.user,
      supabase: authContextA.supabase,
    },
    {
      title: "ส่งรายงานด่วน",
      description: "ทำรายงานสรุปประจำสัปดาห์",
      priority: "high",
      due_date: "2026-10-20",
    },
  );
  assert.equal(task1.user_id, userAId);
  assert.equal(task1.title, "ส่งรายงานด่วน");
  assert.equal(task1.status, "todo");
  assert.equal(task1.due_date, "2026-10-20");
  assert.equal(task1.due_at, null);
  assert.equal(task1.completed_at, null);
  assert.equal(task1.version, 1);

  const duplicateTask1 = await taskController.createTask(
    {
      headers: { "idempotency-key": `g03-create-${timestamp}` },
      authUser: authContextA.user,
      supabase: authContextA.supabase,
    },
    {
      title: "ส่งรายงานด่วน",
      description: "ทำรายงานสรุปประจำสัปดาห์",
      priority: "high",
      due_date: "2026-10-20",
    },
  );
  assert.equal(duplicateTask1.id, task1.id);

  const task2 = await taskController.createTask(
    {
      headers: {},
      authUser: authContextA.user,
      supabase: authContextA.supabase,
    },
    {
      title: "ประชุมลูกค้า",
      priority: "medium",
      due_at: "2026-10-21T14:00:00.000Z",
    },
  );
  assert.equal(
    new Date(task2.due_at).toISOString(),
    "2026-10-21T14:00:00.000Z",
  );
  assert.equal(task2.due_date, null);

  const task3 = await taskController.createTask(
    {
      headers: {},
      authUser: authContextA.user,
      supabase: authContextA.supabase,
    },
    {
      title: "ซื้ออุปกรณ์สำนักงาน",
      priority: "low",
    },
  );

  // 6. User B creates 1 task
  const taskB = await taskController.createTask(
    {
      headers: {},
      authUser: authContextB.user,
      supabase: authContextB.supabase,
    },
    {
      title: "งานส่วนตัวของบ็อบ",
      priority: "high",
    },
  );
  assert.equal(taskB.user_id, userBId);

  // 7. RLS Isolation: User A listTasks sees only 3 tasks
  const userATasks = await taskController.listTasks(
    {
      headers: {},
      authUser: authContextA.user,
      supabase: authContextA.supabase,
    },
    {},
  );
  assert.equal(userATasks.items.length, 3);
  assert.ok(userATasks.items.every((t) => t.user_id === userAId));
  assert.ok(!userATasks.items.some((t) => t.id === taskB.id));

  // User B listTasks sees only 1 task
  const userBTasks = await taskController.listTasks(
    {
      headers: {},
      authUser: authContextB.user,
      supabase: authContextB.supabase,
    },
    {},
  );
  assert.equal(userBTasks.items.length, 1);
  assert.equal(userBTasks.items[0].id, taskB.id);

  const firstPage = await taskController.listTasks(
    {
      headers: {},
      authUser: authContextA.user,
      supabase: authContextA.supabase,
    },
    { limit: "2" },
  );
  assert.equal(firstPage.items.length, 2);
  assert.ok(firstPage.next_cursor);
  const secondPage = await taskController.listTasks(
    {
      headers: {},
      authUser: authContextA.user,
      supabase: authContextA.supabase,
    },
    { limit: "2", cursor: firstPage.next_cursor },
  );
  assert.equal(secondPage.items.length, 1);
  assert.ok(
    !secondPage.items.some((item) =>
      firstPage.items.some((first) => first.id === item.id),
    ),
  );

  // 8. RLS Cross-Access Block: User A tries to get, update, or delete User B task
  await assert.rejects(
    taskController.getTask(
      {
        headers: {},
        authUser: authContextA.user,
        supabase: authContextA.supabase,
      },
      taskB.id,
    ),
    { status: 404 },
  );

  await assert.rejects(
    taskController.updateTask(
      {
        headers: {},
        authUser: authContextA.user,
        supabase: authContextA.supabase,
      },
      taskB.id,
      { title: "Hacked by Alice" },
    ),
    { status: 404 },
  );

  await assert.rejects(
    taskController.deleteTask(
      {
        headers: {},
        authUser: authContextA.user,
        supabase: authContextA.supabase,
      },
      taskB.id,
    ),
    { status: 404 },
  );

  // 9. Complete & Reopen Invariant Test
  // Complete task 1
  const completedTask1 = await taskController.completeTask(
    {
      headers: {},
      authUser: authContextA.user,
      supabase: authContextA.supabase,
    },
    task1.id,
  );
  assert.equal(completedTask1.status, "done");
  assert.ok(completedTask1.completed_at !== null);
  assert.equal(completedTask1.version, 2);

  // Reopen task 1
  const reopenedTask1 = await taskController.updateTask(
    {
      headers: {},
      authUser: authContextA.user,
      supabase: authContextA.supabase,
    },
    task1.id,
    { status: "todo", expected_version: completedTask1.version },
  );
  assert.equal(reopenedTask1.status, "todo");
  assert.equal(reopenedTask1.completed_at, null);
  assert.equal(reopenedTask1.version, 3);

  await assert.rejects(
    taskController.updateTask(
      {
        headers: {},
        authUser: authContextA.user,
        supabase: authContextA.supabase,
      },
      task1.id,
      { title: "stale edit must not win", expected_version: 2 },
    ),
    { status: 409 },
  );

  // 10. Database Constraint: Mutual Exclusion (due_date vs due_at)
  const { error: mutualErr } = await authContextA.supabase
    .from("tasks")
    .insert({
      title: "งานมีทั้งวันที่และเวลา",
      user_id: userAId,
      due_date: "2026-10-20",
      due_at: "2026-10-20T12:00:00Z",
    });
  assert.ok(mutualErr !== null, "DB must reject both due_date and due_at");

  // 11. Delete Task 3
  const deleteResult = await taskController.deleteTask(
    {
      headers: {},
      authUser: authContextA.user,
      supabase: authContextA.supabase,
    },
    task3.id,
  );
  assert.equal(deleteResult.success, true);

  const afterDeleteList = await taskController.listTasks(
    {
      headers: {},
      authUser: authContextA.user,
      supabase: authContextA.supabase,
    },
    {},
  );
  assert.equal(afterDeleteList.items.length, 2);

  console.log("All Live G03 Tasks checks PASSED successfully!");
});
