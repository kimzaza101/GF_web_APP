import assert from "node:assert/strict";
import test from "node:test";

const {
  ApiHealthResponseSchema,
  ProfilePatchSchema,
  ProfileSchema,
  TaskCreateSchema,
  TaskPatchSchema,
} = await import("../packages/contracts/dist/index.js");

test("health contract accepts a healthy API response", () => {
  assert.equal(
    ApiHealthResponseSchema.safeParse({
      status: "ok",
      service: "api",
      timestamp: "2026-10-07T03:00:00.000Z",
    }).success,
    true,
  );
});

test("task create contract rejects user supplied ownership fields", () => {
  assert.equal(
    TaskCreateSchema.safeParse({ title: "เตรียมสไลด์", user_id: "not-allowed" })
      .success,
    false,
  );
});

test("task dates are explicit and cannot be silently combined", () => {
  assert.equal(
    TaskCreateSchema.safeParse({
      title: "เตรียมสไลด์",
      due_date: "2026-10-08",
      due_at: "2026-10-08T12:00:00.000Z",
    }).success,
    false,
  );
  assert.equal(TaskPatchSchema.safeParse({}).success, false);
});

test("profile updates accept valid preferences and reject invalid timezones or ownership", () => {
  assert.equal(
    ProfilePatchSchema.safeParse({ timezone: "Asia/Bangkok", locale: "th-TH" })
      .success,
    true,
  );
  assert.equal(
    ProfilePatchSchema.safeParse({ timezone: "Not/A-Timezone" }).success,
    false,
  );
  assert.equal(
    ProfilePatchSchema.safeParse({ id: "forbidden" }).success,
    false,
  );
});

test("profile updates reject empty patches and invalid display_names", () => {
  assert.equal(ProfilePatchSchema.safeParse({}).success, false);
  assert.equal(
    ProfilePatchSchema.safeParse({ display_name: "" }).success,
    false,
  );
  assert.equal(
    ProfilePatchSchema.safeParse({ display_name: "a".repeat(81) }).success,
    false,
  );
  assert.equal(
    ProfilePatchSchema.safeParse({ display_name: null }).success,
    true,
  );
});

test("profile response contract requires server-owned identity and timestamps", () => {
  assert.equal(
    ProfileSchema.safeParse({
      id: "e8ac0d49-6fb5-4f72-9c64-c9db1cb517af",
      display_name: "Kim",
      avatar_url: null,
      timezone: "Asia/Bangkok",
      locale: "th-TH",
      created_at: "2026-10-07T03:00:00.000Z",
      updated_at: "2026-10-07T03:00:00.000Z",
    }).success,
    true,
  );
  assert.equal(
    ProfileSchema.safeParse({ id: "e8ac0d49-6fb5-4f72-9c64-c9db1cb517af" })
      .success,
    false,
  );
});
