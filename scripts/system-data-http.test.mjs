import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { PostgresDatabase } from "../apps/api/dist/local-data/postgres-database.js";
import {
  ownerHeaders,
  pgSkip,
  useOwnerAuth,
  useTestOwners,
} from "./rev4-test-db.mjs";

const [owner1, owner2] = useTestOwners(
  crypto.randomUUID(),
  crypto.randomUUID(),
);

test(
  "PC-local business APIs enforce owner scope, validation, paging, and versions",
  { skip: pgSkip },
  async () => {
    useOwnerAuth(owner1);
    const { AppModule } = await import("../apps/api/dist/app.module.js");
    const { ProfilesRepository } =
      await import("../apps/api/dist/local-data/profiles.repository.js");
    const app = await NestFactory.create(AppModule, { logger: false });
    try {
      await app.init();
      await app.listen(0, "127.0.0.1");
      const address = app.getHttpServer().address();
      assert.ok(address && typeof address === "object");
      const base = `http://127.0.0.1:${address.port}/system-data/v1`;
      const headers1 = await ownerHeaders(owner1);
      // Only OWNER_USER_ID may use the System; any other account is rejected.
      const headers2 = await ownerHeaders(owner2);
      await app.get(ProfilesRepository).upsert(owner1, {
        display_name: "System owner",
        timezone: "Asia/Bangkok",
        locale: "th-TH",
      });

      assert.equal((await fetch(`${base}/tasks`)).status, 401);
      const injectedOwner = await fetch(`${base}/tasks`, {
        method: "POST",
        headers: headers1,
        body: JSON.stringify({ title: "owner injection", user_id: owner2 }),
      });
      assert.equal(injectedOwner.status, 400);

      const taskPayload = {
        title: "งานเลขหนึ่ง",
        due_at: "2026-10-11T10:00:00+07:00",
      };
      const taskKey = "system-task-key-0001";
      const createTask = () =>
        fetch(`${base}/tasks`, {
          method: "POST",
          headers: { ...headers1, "idempotency-key": taskKey },
          body: JSON.stringify(taskPayload),
        });
      const taskResponse = await createTask();
      assert.equal(taskResponse.status, 201);
      const task = await taskResponse.json();
      assert.equal(task.user_id, owner1);
      assert.equal(task.due_at, "2026-10-11T03:00:00.000Z");
      assert.equal((await (await createTask()).json()).id, task.id);
      const changedReplay = await fetch(`${base}/tasks`, {
        method: "POST",
        headers: { ...headers1, "idempotency-key": taskKey },
        body: JSON.stringify({ title: "payload changed" }),
      });
      assert.equal(changedReplay.status, 409);

      const secondTask = await fetch(`${base}/tasks`, {
        method: "POST",
        headers: headers1,
        body: JSON.stringify({ title: "งานเลขสอง" }),
      });
      assert.equal(secondTask.status, 201);
      const taskPage1 = await fetch(`${base}/tasks?limit=1`, {
        headers: headers1,
      });
      const page1 = await taskPage1.json();
      assert.equal(page1.items.length, 1);
      assert.ok(page1.next_cursor);
      const taskPage2 = await fetch(
        `${base}/tasks?limit=1&cursor=${encodeURIComponent(page1.next_cursor)}`,
        { headers: headers1 },
      );
      const page2 = await taskPage2.json();
      assert.equal(page2.items.length, 1);
      assert.notEqual(page1.items[0].id, page2.items[0].id);
      assert.equal(
        (
          await fetch(`${base}/tasks/${task.id}`, {
            headers: headers2,
          })
        ).status,
        401,
      );
      const taskPatch = await fetch(`${base}/tasks/${task.id}`, {
        method: "PATCH",
        headers: headers1,
        body: JSON.stringify({ title: "งานที่แก้แล้ว", expected_version: 1 }),
      });
      assert.equal(taskPatch.status, 200);
      assert.equal((await taskPatch.json()).version, 2);
      const staleTaskPatch = await fetch(`${base}/tasks/${task.id}`, {
        method: "PATCH",
        headers: headers1,
        body: JSON.stringify({ title: "ทับข้อมูลเก่า", expected_version: 1 }),
      });
      assert.equal(staleTaskPatch.status, 409);
      const taskPatchWithoutVersion = await fetch(`${base}/tasks/${task.id}`, {
        method: "PATCH",
        headers: headers1,
        body: JSON.stringify({ title: "ไม่มีเวอร์ชัน" }),
      });
      assert.equal(taskPatchWithoutVersion.status, 400);
      const conflictingDueFields = await fetch(`${base}/tasks/${task.id}`, {
        method: "PATCH",
        headers: headers1,
        body: JSON.stringify({ due_date: "2026-10-12", expected_version: 2 }),
      });
      assert.equal(conflictingDueFields.status, 400);
      const setDateAfterClearingTime = await fetch(`${base}/tasks/${task.id}`, {
        method: "PATCH",
        headers: headers1,
        body: JSON.stringify({
          due_date: "2026-10-12",
          due_at: null,
          expected_version: 2,
        }),
      });
      assert.equal(setDateAfterClearingTime.status, 200);
      assert.equal(
        (await setDateAfterClearingTime.json()).due_date,
        "2026-10-12",
      );

      const eventPayload = {
        title: "ช่วงเช้า",
        start_at: "2026-10-11T09:00:00+07:00",
        end_at: "2026-10-11T10:00:00+07:00",
      };
      const eventResponse = await fetch(`${base}/events`, {
        method: "POST",
        headers: headers1,
        body: JSON.stringify(eventPayload),
      });
      assert.equal(eventResponse.status, 201);
      const event = await eventResponse.json();
      assert.equal(event.start_at, "2026-10-11T02:00:00.000Z");
      const openEndedResponse = await fetch(`${base}/events`, {
        method: "POST",
        headers: headers1,
        body: JSON.stringify({
          title: "กิจกรรมไม่มีเวลาจบ",
          start_at: "2026-10-11T11:00:00+07:00",
          end_at: null,
        }),
      });
      assert.equal(openEndedResponse.status, 201);
      const openEnded = await openEndedResponse.json();
      const eventQuery = new URLSearchParams({
        start_at: "2026-10-11T03:30:00+07:00",
        end_at: "2026-10-11T12:00:00+07:00",
        limit: "1",
      });
      const eventPage1Response = await fetch(`${base}/events?${eventQuery}`, {
        headers: headers1,
      });
      assert.equal(eventPage1Response.status, 200);
      const eventPage1 = await eventPage1Response.json();
      assert.equal(eventPage1.items.length, 1);
      assert.ok(eventPage1.next_cursor);
      eventQuery.set("cursor", eventPage1.next_cursor);
      const eventPage2Response = await fetch(`${base}/events?${eventQuery}`, {
        headers: headers1,
      });
      const eventPage2 = await eventPage2Response.json();
      assert.equal(eventPage2.items.length, 1);
      assert.equal(eventPage2.items[0].id, openEnded.id);
      const invalidEventRange = await fetch(`${base}/events/${event.id}`, {
        method: "PATCH",
        headers: headers1,
        body: JSON.stringify({
          start_at: "2026-10-11T11:00:00+07:00",
          expected_version: 1,
        }),
      });
      assert.equal(invalidEventRange.status, 400);
      const eventPatch = await fetch(`${base}/events/${event.id}`, {
        method: "PATCH",
        headers: headers1,
        body: JSON.stringify({
          title: "ช่วงเช้าที่แก้แล้ว",
          expected_version: 1,
        }),
      });
      assert.equal(eventPatch.status, 200);
      assert.equal((await eventPatch.json()).version, 2);
      const staleEventPatch = await fetch(`${base}/events/${event.id}`, {
        method: "PATCH",
        headers: headers1,
        body: JSON.stringify({ title: "ข้อมูลเก่า", expected_version: 1 }),
      });
      assert.equal(staleEventPatch.status, 409);
      const foreignEvent = await fetch(`${base}/events/${event.id}`, {
        headers: headers2,
      });
      assert.equal(foreignEvent.status, 401);
      assert.equal(
        (
          await fetch(`${base}/events/${event.id}`, {
            method: "DELETE",
            headers: headers2,
          })
        ).status,
        401,
      );

      const note1Response = await fetch(`${base}/notes`, {
        method: "POST",
        headers: headers1,
        body: JSON.stringify({
          title: "Alpha",
          content: "alpha meeting notes",
        }),
      });
      assert.equal(note1Response.status, 201);
      const note1 = await note1Response.json();
      const note2Response = await fetch(`${base}/notes`, {
        method: "POST",
        headers: headers1,
        body: JSON.stringify({
          title: "Another",
          content: "alpha project notes",
        }),
      });
      assert.equal(note2Response.status, 201);
      const note2 = await note2Response.json();
      const notePage1 = await fetch(`${base}/notes?query=alpha&limit=1`, {
        headers: headers1,
      });
      const notePage = await notePage1.json();
      assert.equal(notePage.items.length, 1);
      assert.ok(notePage.next_cursor);
      const notePage2 = await fetch(
        `${base}/notes?query=alpha&limit=1&cursor=${encodeURIComponent(notePage.next_cursor)}`,
        { headers: headers1 },
      );
      const nextNotePage = await notePage2.json();
      assert.equal(nextNotePage.items.length, 1);
      assert.notEqual(notePage.items[0].id, nextNotePage.items[0].id);
      const notePatch = await fetch(`${base}/notes/${note1.id}`, {
        method: "PATCH",
        headers: headers1,
        body: JSON.stringify({
          content: "beta project notes",
          expected_version: 1,
        }),
      });
      assert.equal(notePatch.status, 200);
      assert.equal((await notePatch.json()).version, 2);
      const refreshedSearch = await fetch(`${base}/notes?query=beta`, {
        headers: headers1,
      });
      assert.equal((await refreshedSearch.json()).items[0].id, note1.id);
      assert.equal(
        (
          await fetch(`${base}/notes/${note2.id}`, {
            headers: headers2,
          })
        ).status,
        401,
      );
      const staleNotePatch = await fetch(`${base}/notes/${note1.id}`, {
        method: "PATCH",
        headers: headers1,
        body: JSON.stringify({ title: "stale note", expected_version: 1 }),
      });
      assert.equal(staleNotePatch.status, 409);

      const profileResponse = await fetch(`${base}/profile`, {
        headers: headers1,
      });
      assert.equal(profileResponse.status, 200);
      const profilePatch = await fetch(`${base}/profile`, {
        method: "PATCH",
        headers: headers1,
        body: JSON.stringify({
          timezone: "America/Vancouver",
          locale: "en-CA",
        }),
      });
      assert.equal(profilePatch.status, 200);
      assert.equal((await profilePatch.json()).timezone, "America/Vancouver");

      await PostgresDatabase.getInstance().run(
        "DELETE FROM profiles WHERE id = ?",
        [owner1],
      );
      const missingProfile = await fetch(`${base}/profile`, {
        headers: headers1,
      });
      assert.equal(missingProfile.status, 404);
      const firstProfileSave = await fetch(`${base}/profile`, {
        method: "PATCH",
        headers: headers1,
        body: JSON.stringify({
          display_name: null,
          timezone: "Asia/Bangkok",
          locale: "th-TH",
        }),
      });
      assert.equal(firstProfileSave.status, 200);
      const createdProfile = await firstProfileSave.json();
      assert.equal(createdProfile.id, owner1);
      assert.equal(createdProfile.display_name, null);
      assert.equal(createdProfile.timezone, "Asia/Bangkok");
      assert.equal(
        (await (await fetch(`${base}/profile`, { headers: headers1 })).json())
          .id,
        owner1,
      );

      const deleteTask = await fetch(`${base}/tasks/${task.id}`, {
        method: "DELETE",
        headers: headers1,
      });
      assert.equal(deleteTask.status, 200);
      assert.equal((await deleteTask.json()).id, task.id);
      const deleteNote = await fetch(`${base}/notes/${note1.id}`, {
        method: "DELETE",
        headers: headers1,
      });
      assert.equal(deleteNote.status, 200);
      assert.equal((await deleteNote.json()).id, note1.id);
    } finally {
      await app.close();
    }
  },
);
