import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import {
  calendarDataKey,
  DeviceCalendarSyncSchema,
  toDeviceCalendarData,
} from "@secretary/contracts";
import { useIsolatedRev4Database } from "./rev4-test-db.mjs";
import { syncDeviceCalendar } from "../apps/client/src/app/core/device-calendar-sync.ts";

const testDatabasePath = useIsolatedRev4Database("device-calendar");
const hash = (d) =>
  crypto.createHash("sha256").update(calendarDataKey(d)).digest("hex");
const data = {
  title: "ทดสอบปฏิทินสองทาง",
  description: "รายละเอียด",
  location: "ห้อง A",
  start_at: "2026-10-22T02:00:00.000Z",
  end_at: "2026-10-22T03:00:00.000Z",
};

test("calendar comparison normalizes offsets, nullable fields and missing duration", () => {
  const projected = toDeviceCalendarData({
    ...data,
    start_at: "2026-10-22T09:00:00+07:00",
    end_at: null,
  });
  assert.deepEqual(projected, data);
  assert.equal(hash(projected), hash(data));
  assert.equal(
    DeviceCalendarSyncSchema.safeParse({
      calendar_id: "1",
      native: { id: "3", aria_id: null, data },
      owner_id: crypto.randomUUID(),
    }).success,
    false,
  );
  assert.equal(
    DeviceCalendarSyncSchema.safeParse({
      calendar_id: "1",
      native: {
        id: "3",
        aria_id: null,
        data: { ...data, end_at: data.start_at },
      },
    }).success,
    false,
  );
});

test("schema 7 upgrades calendar links without changing existing appointments", async () => {
  const { LocalDatabase } =
    await import("../apps/api/dist/local-data/database.js");
  const { EventsRepository } =
    await import("../apps/api/dist/local-data/events.repository.js");
  const databasePath = `${testDatabasePath}.migration`;
  let database = new LocalDatabase(databasePath);
  const owner = crypto.randomUUID();
  const event = new EventsRepository(database).create(owner, data);
  database.db.exec("DROP TABLE device_calendar_links; PRAGMA user_version = 7");
  database.db.close();
  database = new LocalDatabase(databasePath);
  try {
    assert.equal(
      Number(database.db.pragma("user_version", { simple: true })),
      10,
    );
    assert.deepEqual(
      new EventsRepository(database).getById(owner, event.id),
      event,
    );
    assert.equal(
      database.db
        .prepare("SELECT count(*) AS n FROM device_calendar_links")
        .get().n,
      0,
    );
  } finally {
    database.db.close();
  }
});

test("a committed import with a lost acknowledgement invalidates the read view on retry without duplicating the event", async () => {
  const { LocalDatabase } =
    await import("../apps/api/dist/local-data/database.js");
  const { EventsRepository } =
    await import("../apps/api/dist/local-data/events.repository.js");
  const { DeviceCalendarController } =
    await import("../apps/api/dist/local-data/device-calendar.controller.js");
  const database = new LocalDatabase();
  const events = new EventsRepository(database);
  const controller = new DeviceCalendarController(database, events);
  const principal = {
    rev4Principal: {
      ownerId: crypto.randomUUID(),
      deviceId: crypto.randomUUID(),
    },
  };
  const native = {
    id: "701",
    aria_id: null,
    data: { ...data, title: "Lost acknowledgement fixture" },
  };
  let signature = null;
  let revisions = 0;
  let posts = 0;
  const port = {
    calendarId: "701",
    assertCurrent() {},
    touched() {
      revisions++;
    },
    manifestObserved(value) {
      if (value !== signature) {
        revisions++;
        signature = value;
      }
    },
    async manifest(cursor) {
      return controller.manifest(principal, {
        calendar_id: "701",
        start_at: "2026-10-01T00:00:00Z",
        end_at: "2027-10-01T00:00:00Z",
        ...(cursor ? { cursor } : {}),
      });
    },
    async read() {
      return { items: [structuredClone(native)], skipped: [] };
    },
    async write() {
      throw Error("No native write expected for an imported event");
    },
    async post(input) {
      posts++;
      controller.sync(principal, input);
      throw Error("lost response after commit");
    },
  };
  try {
    await assert.rejects(syncDeviceCalendar(port), /lost response/);
    const beforeRetry = revisions;
    await syncDeviceCalendar(port);
    assert.ok(
      revisions > beforeRetry,
      "new canonical manifest invalidates the stale list even when the item is skipped",
    );
    assert.equal(
      events.list(principal.rev4Principal.ownerId, "2026-10-01", "2027-10-01")
        .length,
      1,
    );
    assert.equal(posts, 1);
    const unchanged = revisions;
    await syncDeviceCalendar(port);
    assert.equal(
      revisions,
      unchanged,
      "unchanged manifest avoids redundant view refreshes",
    );
  } finally {
    database.db.close();
  }
});

test("two-way calendar reconciles retries, collisions, conflicts, deletion and owner/device scope over HTTP", async () => {
  const { AppModule } = await import("../apps/api/dist/app.module.js");
  const { LocalSessionService } =
    await import("../apps/api/dist/local-auth/local-session.service.js");
  const { EventsRepository } =
    await import("../apps/api/dist/local-data/events.repository.js");
  const { LocalDatabase } =
    await import("../apps/api/dist/local-data/database.js");
  const app = await NestFactory.create(AppModule, { logger: false });
  try {
    await app.listen(0, "127.0.0.1");
    const base = `http://127.0.0.1:${app.getHttpServer().address().port}/system-data/v1/events/device-calendar`;
    const owner = crypto.randomUUID();
    const otherOwner = crypto.randomUUID();
    const sessions = app.get(LocalSessionService);
    const makeHeaders = (id) => {
      const session = sessions.redeemPairingCode(
        sessions.createPairingCode(id),
        crypto.randomUUID(),
        "127.0.0.1",
        id,
      );
      return {
        authorization: `Bearer ${session.accessToken}`,
        "content-type": "application/json",
      };
    };
    const headers = makeHeaders(owner);
    const other = makeHeaders(otherOwner);
    const secondDevice = makeHeaders(owner);
    const events = app.get(EventsRepository);
    const post = async (body, auth = headers, status = 201) => {
      const response = await fetch(base, {
        method: "POST",
        headers: auth,
        body: JSON.stringify(body),
      });
      const value = await response.json();
      assert.equal(response.status, status, JSON.stringify(value));
      return value;
    };
    const manifest = async (auth = headers, calendar = "10") => {
      const response = await fetch(
        `${base}?calendar_id=${calendar}&start_at=2026-10-01T00:00:00Z&end_at=2027-10-01T00:00:00Z`,
        { headers: auth },
      );
      assert.equal(response.status, 200);
      return response.json();
    };
    assert.equal((await fetch(base)).status, 401);
    await post(
      { calendar_id: "10", native: null, owner_id: otherOwner },
      headers,
      400,
    );
    const native = { id: "100", aria_id: null, data };
    const input = { calendar_id: "10", native };
    const first = await post(input);
    assert.equal(first.status, "linked");
    assert.equal((await post(input)).event_id, first.event_id);
    assert.equal((await manifest()).items.length, 1);
    assert.equal((await manifest()).items[0].base_hash, hash(data));
    assert.equal((await manifest(other)).items.length, 0);
    assert.equal((await manifest(secondDevice)).items[0].native_id, null);
    assert.equal((await manifest(headers, "11")).items[0].native_id, null);
    await post({ ...input, event_id: first.event_id }, other, 400);

    native.data = {
      ...data,
      title: "แก้จากมือถือ",
      start_at: "2026-10-22T04:00:00Z",
      end_at: "2026-10-22T05:00:00Z",
    };
    const imported = await post(input);
    assert.equal(imported.status, "linked");
    assert.equal(events.getById(owner, first.event_id).title, "แก้จากมือถือ");
    const version = events.getById(owner, first.event_id).version;
    await post(input);
    assert.equal(events.getById(owner, first.event_id).version, version);

    events.patch(owner, first.event_id, { title: "แก้จาก ARIA" }, version);
    const exported = await post(input);
    assert.equal(exported.status, "write");
    assert.equal(exported.aria.title, "แก้จาก ARIA");
    native.data = exported.aria;
    assert.equal((await post(input)).status, "linked");

    events.patch(owner, first.event_id, { title: "ARIA conflict" });
    native.data = { ...native.data, title: "Device conflict" };
    const conflict = await post(input);
    assert.equal(conflict.status, "conflict");
    assert.equal(events.getById(owner, first.event_id).title, "ARIA conflict");
    const resolve = {
      ...input,
      resolution: {
        side: "device",
        aria_version: conflict.version,
        native_hash: hash(native.data),
      },
    };
    const chosen = await post(resolve);
    assert.equal(chosen.status, "linked");
    assert.equal(
      events.getById(owner, first.event_id).title,
      "Device conflict",
    );
    assert.equal((await post(resolve)).status, "linked");
    events.patch(owner, first.event_id, { title: "ARIA second conflict" });
    await post(resolve, headers, 409);
    native.data = { ...native.data, title: "Device second conflict" };
    const conflict2 = await post(input);
    const chosenAria = await post({
      ...input,
      resolution: {
        side: "aria",
        aria_version: conflict2.version,
        native_hash: hash(native.data),
      },
    });
    assert.equal(chosenAria.status, "write");
    native.data = chosenAria.aria;
    await post(input);

    // Lost create acknowledgement recovers by marker, without a duplicate import.
    const ariaOnly = events.create(owner, { ...data, title: "ARIA only" });
    const pending = await post({
      calendar_id: "10",
      event_id: ariaOnly.id,
      native: null,
    });
    assert.equal(pending.status, "write");
    const recovered = await post({
      calendar_id: "10",
      native: { id: "200", aria_id: ariaOnly.id, data: pending.aria },
    });
    assert.equal(recovered.event_id, ariaOnly.id);
    assert.equal(recovered.status, "linked");

    const exact = events.create(owner, {
      ...data,
      title: "Exact existing match",
    });
    const matched = await post({
      calendar_id: "10",
      native: { id: "300", aria_id: null, data: toDeviceCalendarData(exact) },
    });
    assert.equal(matched.event_id, exact.id);
    // Similar title/time does not merge different contents.
    const separate = await post({
      calendar_id: "10",
      native: {
        id: "301",
        aria_id: null,
        data: { ...toDeviceCalendarData(exact), location: "different" },
      },
    });
    assert.notEqual(separate.event_id, exact.id);
    await post(
      {
        calendar_id: "10",
        event_id: exact.id,
        native: {
          id: "999",
          aria_id: exact.id,
          data: toDeviceCalendarData(exact),
        },
      },
      headers,
      409,
    );

    // Neither side's deleted record is recreated on a later sync.
    assert.equal(
      (
        await post({
          calendar_id: "10",
          event_id: first.event_id,
          native: null,
        })
      ).status,
      "missing",
    );
    events.delete(owner, first.event_id);
    assert.equal((await post(input)).status, "missing");
    assert.equal(events.getById(owner, first.event_id), null);

    // Boundaries remain tracked after moving outside the initial time window.
    events.patch(owner, ariaOnly.id, {
      start_at: "2029-01-01T00:00:00.000Z",
      end_at: "2029-01-01T01:00:00.000Z",
    });
    assert.ok((await manifest()).items.some((v) => v.event_id === ariaOnly.id));
    assert.equal(
      Number(
        app.get(LocalDatabase).db.pragma("user_version", { simple: true }),
      ),
      10,
    );
    assert.ok(
      app
        .get(LocalDatabase)
        .db.prepare("SELECT count(*) AS n FROM device_calendar_links")
        .get().n >= 4,
    );

    // Exercise the shipped client coordinator against the real HTTP reconciler.
    const deviceRows = new Map();
    const coordinatorEvent = events.create(owner, {
      ...data,
      title: "Coordinator replay",
    });
    let writes = 0;
    let posts = 0;
    let loseAck = true;
    const port = {
      calendarId: "20",
      assertCurrent() {},
      touched() {},
      async manifest(cursor) {
        const params = new URLSearchParams({
          calendar_id: "20",
          start_at: "2026-10-01T00:00:00Z",
          end_at: "2027-10-01T00:00:00Z",
        });
        if (cursor) params.set("cursor", cursor);
        return (await fetch(`${base}?${params}`, { headers })).json();
      },
      async read() {
        return {
          items: structuredClone([...deviceRows.values()]),
          skipped: [],
        };
      },
      async post(input) {
        posts++;
        if (loseAck && input.native && input.event_id === coordinatorEvent.id) {
          loseAck = false;
          throw new Error("simulated lost acknowledgement");
        }
        return post(input);
      },
      async write(result, expected) {
        writes++;
        const saved = {
          id: expected?.id ?? String(1000 + deviceRows.size),
          aria_id: result.event_id,
          data: result.aria,
        };
        deviceRows.set(saved.id, saved);
        return saved;
      },
    };
    await assert.rejects(syncDeviceCalendar(port), /lost acknowledgement/);
    await syncDeviceCalendar(port);
    assert.equal(
      [...deviceRows.values()].filter((v) => v.aria_id === coordinatorEvent.id)
        .length,
      1,
    );
    const beforeIdle = posts;
    const writesBeforeIdle = writes;
    await syncDeviceCalendar(port);
    assert.equal(
      posts,
      beforeIdle,
      "unchanged pairs make no per-event requests",
    );
    assert.equal(writes, writesBeforeIdle);
    const row = [...deviceRows.values()].find(
      (v) => v.aria_id === coordinatorEvent.id,
    );
    row.data = { ...row.data, title: "Coordinator native edit" };
    await syncDeviceCalendar(port);
    assert.equal(
      events.getById(owner, coordinatorEvent.id).title,
      "Coordinator native edit",
    );
    events.patch(owner, coordinatorEvent.id, {
      title: "Coordinator server conflict",
    });
    row.data = { ...row.data, title: "Coordinator native conflict" };
    const conflicted = await syncDeviceCalendar(port);
    const reviewed = conflicted.conflicts.find(
      (v) => v.event_id === coordinatorEvent.id,
    );
    assert.ok(reviewed);
    row.data = { ...row.data, title: "Changed after review" };
    await assert.rejects(
      syncDeviceCalendar({
        ...port,
        resolution: { conflict: reviewed, side: "aria" },
      }),
      /นัดหมายเปลี่ยนแล้ว/,
    );
    const current = (await syncDeviceCalendar(port)).conflicts.find(
      (v) => v.event_id === coordinatorEvent.id,
    );
    await syncDeviceCalendar({
      ...port,
      resolution: { conflict: current, side: "device" },
    });
    assert.equal(
      events.getById(owner, coordinatorEvent.id).title,
      "Changed after review",
    );
    // A logout between the plan and native write prevents that write.
    events.patch(owner, coordinatorEvent.id, { title: "Guarded update" });
    let currentSession = true;
    const beforeGuard = writes;
    await assert.rejects(
      syncDeviceCalendar({
        ...port,
        assertCurrent() {
          if (!currentSession) throw new Error("session changed");
        },
        async post(input) {
          const result = await port.post(input);
          currentSession = false;
          return result;
        },
      }),
      /session changed/,
    );
    assert.equal(writes, beforeGuard);
  } finally {
    await app.close();
  }
});
