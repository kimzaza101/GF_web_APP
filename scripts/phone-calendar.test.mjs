import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import {
  boundPhoneCalendarUpload,
  PHONE_CALENDAR_MAX_BYTES,
  phoneCalendarRange,
  PhoneCalendarViewSchema,
} from "@secretary/contracts";
import { useIsolatedRev4Database } from "./rev4-test-db.mjs";
const databasePath = useIsolatedRev4Database("phone-calendar");
const item = {
  id: "1:3",
  title: "วันหยุดทดสอบ",
  calendar: "วันหยุดไทย",
  description: "อ่านอย่างเดียว",
  start_date: "2026-10-23",
  end_date: "2026-10-24",
};

test("phone calendar keeps date-only ranges and bounds the actual UTF-8 relay body", () => {
  assert.deepEqual(phoneCalendarRange("2026-10"), {
    start: Date.parse("2026-10-01T00:00:00Z"),
    end: Date.parse("2026-11-01T00:00:00Z"),
  });
  assert.throws(() => phoneCalendarRange("2026-13"));
  const bounded = boundPhoneCalendarUpload({
    month: "2026-10",
    request_id: crypto.randomUUID(),
    captured_at: new Date().toISOString(),
    calendar_name: null,
    truncated: false,
    items: Array.from({ length: 1000 }, (_, i) => ({
      ...item,
      id: `1:${i}`,
      description: "ก".repeat(5000),
    })),
  });
  assert.equal(bounded.truncated, true);
  assert.ok(bounded.items.length > 0 && bounded.items.length < 1000);
  assert.ok(
    Buffer.byteLength(JSON.stringify(bounded)) <= PHONE_CALENDAR_MAX_BYTES,
  );
});

test("schema9 upgrades without changing canonical appointments", async () => {
  const { LocalDatabase } =
    await import("../apps/api/dist/local-data/database.js");
  const { EventsRepository } =
    await import("../apps/api/dist/local-data/events.repository.js");
  let database = new LocalDatabase(databasePath + ".migration");
  const owner = crypto.randomUUID();
  const event = new EventsRepository(database).create(owner, {
    title: "Existing",
    start_at: "2026-10-25T09:00:00Z",
    end_at: null,
    category: "work",
  });
  database.db.exec(
    "DROP TABLE phone_calendar_requests;DROP TABLE phone_calendar_snapshots;PRAGMA user_version=9",
  );
  database.db.close();
  database = new LocalDatabase(databasePath + ".migration");
  try {
    assert.equal(
      Number(database.db.pragma("user_version", { simple: true })),
      10,
    );
    assert.deepEqual(
      new EventsRepository(database).getById(owner, event.id),
      event,
    );
  } finally {
    database.db.close();
  }
});

test("paired PC reads only its owner's requested phone snapshot; expiry, replay, source binding and limits", async () => {
  const { AppModule } = await import("../apps/api/dist/app.module.js");
  const { LocalSessionService } =
    await import("../apps/api/dist/local-auth/local-session.service.js");
  const { LocalDatabase } =
    await import("../apps/api/dist/local-data/database.js");
  const app = await NestFactory.create(AppModule, { logger: false });
  try {
    await app.listen(0, "127.0.0.1");
    const base = `http://127.0.0.1:${app.getHttpServer().address().port}/system-data/v1/events/phone-calendar`;
    const sessions = app.get(LocalSessionService);
    const db = app.get(LocalDatabase).db;
    const owner = crypto.randomUUID(),
      otherOwner = crypto.randomUUID();
    const headers = (id) => {
      const device = crypto.randomUUID();
      const s = sessions.redeemPairingCode(
        sessions.createPairingCode(id),
        device,
        "127.0.0.1",
        id,
      );
      return {
        device,
        auth: {
          authorization: `Bearer ${s.accessToken}`,
          "content-type": "application/json",
        },
      };
    };
    const pc = headers(owner),
      phone = headers(owner),
      foreign = headers(otherOwner),
      phone2 = headers(owner);
    const http = async (
      path,
      source = pc,
      body,
      status = body === undefined ? 200 : 201,
    ) => {
      const r = await fetch(base + path, {
        headers: source.auth,
        ...(body === undefined
          ? {}
          : { method: "POST", body: JSON.stringify(body) }),
      });
      const v = await r.json();
      assert.equal(r.status, status, JSON.stringify(v));
      return v;
    };
    assert.equal((await fetch(base + "?month=2026-10")).status, 401);
    await http("?month=2026-13", pc, undefined, 400);
    await http("/request", pc, { month: "2026-10", owner_id: otherOwner }, 400);
    const request = await http("/request", pc, { month: "2026-10" });
    assert.equal(
      (await http("/request", pc, { month: "2026-10" })).request_id,
      request.request_id,
    );
    assert.equal((await http("/pending", foreign)).items.length, 0);
    assert.equal(
      (await http("/pending", phone)).items[0].request_id,
      request.request_id,
    );
    const upload = {
      month: "2026-10",
      request_id: request.request_id,
      captured_at: new Date().toISOString(),
      calendar_name: "ส่วนตัว",
      truncated: false,
      items: [item],
    };
    await http("", foreign, upload, 409);
    await http(
      "",
      phone,
      { ...upload, captured_at: "2020-01-01T00:00:00Z" },
      400,
    );
    await http(
      "",
      phone,
      {
        ...upload,
        items: [{ ...item, start_date: "2027-01-01", end_date: "2027-01-02" }],
      },
      400,
    );
    await http("", phone, upload);
    await http("", phone, upload); // lost acknowledgement retry
    const view = PhoneCalendarViewSchema.parse(await http("?month=2026-10"));
    assert.equal(view.device_id, phone.device);
    assert.equal(view.pending, false);
    assert.deepEqual(view.snapshot.items, [item]);
    assert.equal((await http("?month=2026-10", foreign)).snapshot, null);
    await http(
      "/request",
      foreign,
      { month: "2026-10", device_id: phone.device },
      404,
    );
    await http("", phone2, upload, 409);
    assert.equal((await http("/pending", phone)).items.length, 0);
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM events").get().n,
      0,
      "all-day observations must not be imported as appointments",
    );
    const octoberId = view.device_id;
    const refresh = await http("/request", pc, {
      month: "2026-10",
      device_id: octoberId,
    });
    assert.equal(
      (await http("/pending", phone2)).items.length,
      0,
      "a targeted read never goes to another device",
    );
    await http("", phone2, { ...upload, request_id: refresh.request_id }, 409);
    await http("", phone, {
      ...upload,
      request_id: refresh.request_id,
      captured_at: new Date().toISOString(),
      items: [],
    });
    assert.deepEqual(
      (await http("?month=2026-10")).snapshot.items,
      [],
      "explicit fresh empty snapshot replaces old holidays",
    );
    const expired = await http("/request", pc, { month: "2026-11" });
    db.prepare(
      "UPDATE phone_calendar_requests SET expires_at='2000-01-01T00:00:00.000Z' WHERE request_id=?",
    ).run(expired.request_id);
    await http(
      "",
      phone,
      {
        ...upload,
        month: "2026-11",
        request_id: expired.request_id,
        items: [],
      },
      409,
    );
    assert.equal((await http("?month=2026-11")).snapshot, null);
    const huge = await http("/request", pc, { month: "2026-10" });
    await http(
      "",
      phone,
      {
        ...upload,
        request_id: huge.request_id,
        items: Array.from({ length: 5 }, (_, i) => ({
          ...item,
          id: `3:${i}`,
          description: "ก".repeat(5000),
        })),
      },
      400,
    );
    const ownerCount = db
      .prepare(
        "SELECT count(*) AS n FROM phone_calendar_snapshots WHERE owner_id=?",
      )
      .get(owner).n;
    assert.equal(ownerCount, 1);
    // Current request can publish a bounded/truncated observation, with disclosure.
    await http("", phone, {
      ...upload,
      request_id: huge.request_id,
      captured_at: new Date().toISOString(),
      truncated: true,
    });
    assert.equal((await http("?month=2026-10")).snapshot.truncated, true);
    for (let m = 1; m <= 12; m++)
      await http("/request", pc, {
        month: `2027-${String(m).padStart(2, "0")}`,
      });
    await http("/request", pc, { month: "2028-01" }, 409);
    assert.equal(
      (await http("?month=2026-10")).snapshot.items[0].end_date,
      "2026-10-24",
    );
  } finally {
    await app.close();
  }
});
