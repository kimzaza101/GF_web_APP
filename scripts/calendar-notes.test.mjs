import assert from "node:assert/strict";
import test from "node:test";

const {
  EventCreateSchema,
  EventListQuerySchema,
  EventPatchSchema,
  NoteCreateSchema,
  NoteListQuerySchema,
  NotePatchSchema,
} = await import("../packages/contracts/dist/index.js");

test("Event create requires offset-aware timestamps and accepts an open-ended event", () => {
  assert.equal(
    EventCreateSchema.safeParse({
      title: "นัดคุยงาน",
      start_at: "2026-10-15T09:00:00+07:00",
      end_at: null,
      location: "ออนไลน์",
    }).success,
    true,
  );
  assert.equal(
    EventCreateSchema.safeParse({
      title: "ไม่มี timezone",
      start_at: "2026-10-15T09:00:00",
    }).success,
    false,
  );
});

test("Event create and update reject reversed or zero-length time ranges", () => {
  assert.equal(
    EventCreateSchema.safeParse({
      title: "ช่วงเวลาผิด",
      start_at: "2026-10-15T10:00:00+07:00",
      end_at: "2026-10-15T10:00:00+07:00",
    }).success,
    false,
  );
  assert.equal(
    EventPatchSchema.safeParse({
      start_at: "2026-10-15T11:00:00+07:00",
      end_at: "2026-10-15T10:00:00+07:00",
      expected_version: 1,
    }).success,
    false,
  );
  assert.equal(
    EventPatchSchema.safeParse({ expected_version: 1 }).success,
    false,
  );
});

test("Event range queries require a positive bounded interval", () => {
  const valid = EventListQuerySchema.safeParse({
    start_at: "2026-10-01T00:00:00+07:00",
    end_at: "2026-11-01T00:00:00+07:00",
    limit: "25",
  });
  assert.equal(valid.success, true);
  if (valid.success) assert.equal(valid.data.limit, 25);
  assert.equal(
    EventListQuerySchema.safeParse({
      start_at: "2026-10-01T00:00:00Z",
      end_at: "2026-10-01T00:00:00Z",
    }).success,
    false,
  );
  assert.equal(
    EventListQuerySchema.safeParse({
      start_at: "2026-10-01T00:00:00Z",
      end_at: "2026-11-01T00:00:00Z",
      limit: "101",
    }).success,
    false,
  );
});

test("Note create accepts Thai text and Markdown but rejects ownership fields", () => {
  assert.equal(
    NoteCreateSchema.safeParse({
      title: "ไอเดีย",
      content: "## หัวข้อ\nข้อความสำหรับค้นหา",
    }).success,
    true,
  );
  assert.equal(
    NoteCreateSchema.safeParse({
      title: "ลองยึดข้อมูลคนอื่น",
      content: "text",
      user_id: "00000000-0000-4000-8000-000000000000",
    }).success,
    false,
  );
  assert.equal(
    NoteCreateSchema.safeParse({ title: "ว่าง", content: "  " }).success,
    false,
  );
});

test("Note patch requires a change and a positive expected version is optional", () => {
  assert.equal(
    NotePatchSchema.safeParse({ content: "ข้อความใหม่", expected_version: 2 })
      .success,
    true,
  );
  assert.equal(
    NotePatchSchema.safeParse({ expected_version: 2 }).success,
    false,
  );
  assert.equal(NotePatchSchema.safeParse({ content: "" }).success, false);
});

test("Note search trims the phrase and limits its length", () => {
  const parsed = NoteListQuerySchema.safeParse({
    query: "  ประชุมทีม  ",
    limit: "10",
  });
  assert.equal(parsed.success, true);
  if (parsed.success) {
    assert.equal(parsed.data.query, "ประชุมทีม");
    assert.equal(parsed.data.limit, 10);
  }
  assert.equal(
    NoteListQuerySchema.safeParse({ query: "x".repeat(101) }).success,
    false,
  );
});
