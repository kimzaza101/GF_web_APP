import test from "node:test";
import assert from "node:assert/strict";
import { RemindersRepository } from "../apps/api/dist/local-data/reminders.repository.js";
import { pgSkip, useTestOwners } from "./rev4-test-db.mjs";

const [testUser1, testUser2] = useTestOwners(
  "aaaa0001-0000-4000-8000-000000000001",
  "aaaa0002-0000-4000-8000-000000000002",
);

test(
  "P10B: RemindersRepository lifecycle (create, due query, markFired, cancel)",
  { skip: pgSkip },
  async () => {
    const repo = new RemindersRepository();

    // 1. Create future reminder
    const reminderFuture = await repo.create(testUser1, {
      title: "นัดหมายในอนาคต",
      remind_at: "2026-10-15T10:00:00Z",
      target_type: "event",
      target_id: "eeee0001-0000-4000-8000-000000000001",
    });
    assert.ok(reminderFuture.id);
    assert.equal(reminderFuture.status, "pending");

    // 2. Create due reminder
    const reminderDue = await repo.create(testUser1, {
      title: "เตือนกินยา",
      remind_at: "2026-10-10T08:00:00Z",
    });

    // Query due as of 2026-10-10T08:30:00Z
    const dueList = await repo.listDue(testUser1, "2026-10-10T08:30:00Z");
    assert.ok(dueList.some((r) => r.id === reminderDue.id));
    assert.ok(!dueList.some((r) => r.id === reminderFuture.id));

    // 3. Mark fired
    const fired = await repo.markFired(testUser1, reminderDue.id);
    assert.equal(fired.status, "fired");

    // Fired reminder should no longer appear in listDue
    const dueAfterFired = await repo.listDue(testUser1, "2026-10-10T08:30:00Z");
    assert.ok(!dueAfterFired.some((r) => r.id === reminderDue.id));

    // 4. Cancel reminderFuture
    const cancelled = await repo.cancel(testUser1, reminderFuture.id);
    assert.equal(cancelled.status, "cancelled");

    // 5. User isolation
    const user2List = await repo.list(testUser2);
    assert.ok(!user2List.some((r) => r.id === reminderDue.id));
    const cannotFireUser2 = await repo.markFired(testUser2, reminderDue.id);
    assert.equal(cannotFireUser2, null, "User 2 cannot fire User 1 reminder");
  },
);
