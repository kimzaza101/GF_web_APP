import assert from "node:assert/strict";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = process.env.SUPABASE_URL ?? "http://127.0.0.1:54321";
const PUBLISHABLE_KEY =
  process.env.SUPABASE_PUBLISHABLE_KEY ??
  "sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH";
const MAILPIT_URL = "http://127.0.0.1:54324";

process.env.SUPABASE_URL = SUPABASE_URL;
process.env.SUPABASE_PUBLISHABLE_KEY = PUBLISHABLE_KEY;

const { EventController } =
  await import("../apps/api/dist/events/event.controller.js");
const { NoteController } =
  await import("../apps/api/dist/notes/note.controller.js");
const { SupabaseRequestAuthenticator } =
  await import("../apps/api/dist/auth/supabase-request-authenticator.js");
const supabase = createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function confirmationLink(email) {
  const response = await fetch(`${MAILPIT_URL}/api/v1/messages`);
  const data = await response.json();
  const message = data.messages.find((item) =>
    item.To.some((recipient) => recipient.Address === email),
  );
  if (!message) throw new Error(`No confirmation email for ${email}`);
  const detailResponse = await fetch(
    `${MAILPIT_URL}/api/v1/message/${message.ID}`,
  );
  const detail = await detailResponse.json();
  const link = (detail.Text || detail.HTML || "").match(
    /https?:\/\/[^\s"']+/u,
  )?.[0];
  if (!link) throw new Error(`No confirmation link for ${email}`);
  return link;
}

async function createUser(prefix) {
  const email = `${prefix}_${Date.now()}_${crypto.randomUUID()}@example.test`;
  const password = "StrongPassword123!@#";
  const { error } = await supabase.auth.signUp({ email, password });
  assert.equal(error, null, error?.message);
  const link = await confirmationLink(email);
  const url = new URL(link);
  const tokenHash = url.searchParams.get("token_hash");
  if (tokenHash) {
    const result = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: url.searchParams.get("type") ?? "signup",
    });
    assert.equal(result.error, null, result.error?.message);
  } else {
    const response = await fetch(link, { redirect: "manual" });
    assert.ok(response.status < 400);
  }
  const { data, error: signInError } = await supabase.auth.signInWithPassword({
    email,
    password,
  });
  assert.equal(signInError, null, signInError?.message);
  return data.session.access_token;
}

test("Live G04: Events and Notes CRUD, search, overlap, RLS, and concurrency", async () => {
  const [tokenA, tokenB] = await Promise.all([
    createUser("g04_user_a"),
    createUser("g04_user_b"),
  ]);
  const authenticator = new SupabaseRequestAuthenticator();
  const [authA, authB] = await Promise.all([
    authenticator.authenticate(`Bearer ${tokenA}`),
    authenticator.authenticate(`Bearer ${tokenB}`),
  ]);
  const requestA = {
    headers: {},
    authUser: authA.user,
    supabase: authA.supabase,
  };
  const requestB = {
    headers: {},
    authUser: authB.user,
    supabase: authB.supabase,
  };
  const events = new EventController();
  const notes = new NoteController();

  const overnight = await events.createEvent(requestA, {
    title: "ข้ามเที่ยงคืน",
    start_at: "2026-10-31T23:30:00-04:00",
    end_at: "2026-11-01T01:30:00-04:00",
  });
  const dstCrossing = await events.createEvent(requestA, {
    title: "ช่วงเปลี่ยน DST",
    start_at: "2026-11-01T00:30:00-04:00",
    end_at: "2026-11-01T02:30:00-05:00",
  });
  const noEnd = await events.createEvent(requestA, {
    title: "นัดหมายไม่มีเวลาสิ้นสุด",
    start_at: "2026-11-01T05:45:00Z",
  });
  const boundary = await events.createEvent(requestA, {
    title: "เริ่มตรงขอบเขตท้าย",
    start_at: "2026-11-01T06:00:00Z",
    end_at: "2026-11-01T07:00:00Z",
  });
  const eventB = await events.createEvent(requestB, {
    title: "เหตุการณ์ของผู้ใช้ B",
    start_at: "2026-11-01T05:15:00Z",
    end_at: "2026-11-01T05:45:00Z",
  });

  assert.equal(overnight.user_id, authA.user.id);
  assert.equal(overnight.version, 1);
  assert.equal(
    new Date(dstCrossing.end_at).getTime() -
      new Date(dstCrossing.start_at).getTime(),
    3 * 60 * 60 * 1000,
  );
  const overlapQuery = {
    start_at: "2026-11-01T05:00:00Z",
    end_at: "2026-11-01T06:00:00Z",
  };
  const overlap = await events.listEvents(requestA, overlapQuery);
  const overlapIds = overlap.items.map((event) => event.id);
  assert.ok(
    overlapIds.includes(overnight.id),
    "cross-midnight event overlaps the range",
  );
  assert.ok(
    overlapIds.includes(dstCrossing.id),
    "DST-crossing event overlaps by instant",
  );
  assert.ok(
    overlapIds.includes(noEnd.id),
    "an event without end_at is included at its start",
  );
  assert.ok(
    !overlapIds.includes(boundary.id),
    "start_at at the exclusive range end is excluded",
  );
  assert.ok(!overlapIds.includes(eventB.id), "RLS hides another user's event");

  const visibleEvents = await events.listEvents(requestA, {
    start_at: "2026-10-31T00:00:00Z",
    end_at: "2026-11-02T00:00:00Z",
    limit: 2,
  });
  assert.equal(visibleEvents.items.length, 2);
  assert.ok(visibleEvents.next_cursor);
  const nextEvents = await events.listEvents(requestA, {
    start_at: "2026-10-31T00:00:00Z",
    end_at: "2026-11-02T00:00:00Z",
    limit: 2,
    cursor: visibleEvents.next_cursor,
  });
  assert.ok(
    nextEvents.items.every((event) =>
      visibleEvents.items.every((firstPage) => firstPage.id !== event.id),
    ),
  );

  await assert.rejects(events.getEvent(requestA, eventB.id), { status: 404 });
  const updatedEvent = await events.updateEvent(requestA, overnight.id, {
    title: "ข้ามวันและแก้แล้ว",
    expected_version: 1,
  });
  assert.equal(updatedEvent.version, 2);
  await assert.rejects(
    events.updateEvent(requestA, overnight.id, {
      title: "stale update",
      expected_version: 1,
    }),
    { status: 409 },
  );
  await assert.rejects(
    events.createEvent(requestA, {
      title: "ช่วงเวลาย้อนกลับ",
      start_at: "2026-11-01T10:00:00+07:00",
      end_at: "2026-11-01T09:00:00+07:00",
    }),
    { status: 400 },
  );

  const thaiNote = await notes.createNote(requestA, {
    title: "ประชุมทีม",
    content: "หัวข้อ: งบประมาณไตรมาสหน้า\nรายการติดตามผล",
  });
  const literalMarkup = await notes.createNote(requestA, {
    title: "ข้อความที่ต้องแสดงเป็นตัวอักษร",
    content: "<img src=x onerror=alert(1)> มีเครื่องหมาย % อยู่",
  });
  const noteB = await notes.createNote(requestB, {
    title: "บันทึกของผู้ใช้ B",
    content: "แผนส่วนตัว",
  });
  assert.equal(
    literalMarkup.content,
    "<img src=x onerror=alert(1)> มีเครื่องหมาย % อยู่",
  );

  const thaiSearch = await notes.listNotes(requestA, { query: "งบประมาณ" });
  assert.deepEqual(
    thaiSearch.items.map((note) => note.id),
    [thaiNote.id],
  );
  const literalPercentSearch = await notes.listNotes(requestA, { query: "%" });
  assert.deepEqual(
    literalPercentSearch.items.map((note) => note.id),
    [literalMarkup.id],
  );
  const visibleNotes = await notes.listNotes(requestA, { limit: 1 });
  assert.equal(visibleNotes.items.length, 1);
  assert.ok(visibleNotes.next_cursor);
  const nextNotes = await notes.listNotes(requestA, {
    limit: 1,
    cursor: visibleNotes.next_cursor,
  });
  assert.ok(
    nextNotes.items.every((note) => note.id !== visibleNotes.items[0]?.id),
  );
  assert.ok(
    ![...visibleNotes.items, ...nextNotes.items].some(
      (note) => note.id === noteB.id,
    ),
  );

  await assert.rejects(notes.getNote(requestA, noteB.id), { status: 404 });
  const updatedNote = await notes.updateNote(requestA, thaiNote.id, {
    content: "งบประมาณได้รับการยืนยันแล้ว",
    expected_version: 1,
  });
  assert.equal(updatedNote.version, 2);
  await assert.rejects(
    notes.updateNote(requestA, thaiNote.id, {
      title: "stale update",
      expected_version: 1,
    }),
    { status: 409 },
  );

  assert.deepEqual(await events.deleteEvent(requestA, boundary.id), {
    success: true,
    id: boundary.id,
  });
  assert.deepEqual(await notes.deleteNote(requestA, literalMarkup.id), {
    success: true,
    id: literalMarkup.id,
  });
  await Promise.all([
    events.deleteEvent(requestA, overnight.id),
    events.deleteEvent(requestA, dstCrossing.id),
    events.deleteEvent(requestA, noEnd.id),
    events.deleteEvent(requestB, eventB.id),
    notes.deleteNote(requestA, thaiNote.id),
    notes.deleteNote(requestB, noteB.id),
  ]);
  console.log("All Live G04 Events and Notes checks PASSED successfully!");
});
