import test from "node:test";
import assert from "node:assert/strict";
import { RemindersRepository } from "../apps/api/dist/local-data/reminders.repository.js";
import { useIsolatedRev4Database } from "./rev4-test-db.mjs";

useIsolatedRev4Database("p10-reminders");

const testUser1 = "aaaa0001-0000-4000-8000-000000000001";
const testUser2 = "aaaa0002-0000-4000-8000-000000000002";

test("P10B: RemindersRepository lifecycle (create, due query, markFired, cancel)", () => {
  const repo = new RemindersRepository();

  // 1. Create future reminder
  const reminderFuture = repo.create(testUser1, {
    title: "นัดหมายในอนาคต",
    remind_at: "2026-10-15T10:00:00Z",
    target_type: "event",
    target_id: "eeee0001-0000-4000-8000-000000000001",
  });
  assert.ok(reminderFuture.id);
  assert.equal(reminderFuture.status, "pending");

  // 2. Create due reminder
  const reminderDue = repo.create(testUser1, {
    title: "เตือนกินยา",
    remind_at: "2026-10-10T08:00:00Z",
  });

  // Query due as of 2026-10-10T08:30:00Z
  const dueList = repo.listDue(testUser1, "2026-10-10T08:30:00Z");
  assert.ok(dueList.some((r) => r.id === reminderDue.id));
  assert.ok(!dueList.some((r) => r.id === reminderFuture.id));

  // 3. Mark fired
  const fired = repo.markFired(testUser1, reminderDue.id);
  assert.equal(fired.status, "fired");

  // Fired reminder should no longer appear in listDue
  const dueAfterFired = repo.listDue(testUser1, "2026-10-10T08:30:00Z");
  assert.ok(!dueAfterFired.some((r) => r.id === reminderDue.id));

  // 4. Cancel reminderFuture
  const cancelled = repo.cancel(testUser1, reminderFuture.id);
  assert.equal(cancelled.status, "cancelled");

  // 5. User isolation
  const user2List = repo.list(testUser2);
  assert.ok(!user2List.some((r) => r.id === reminderDue.id));
  const cannotFireUser2 = repo.markFired(testUser2, reminderDue.id);
  assert.equal(cannotFireUser2, null, "User 2 cannot fire User 1 reminder");
});
