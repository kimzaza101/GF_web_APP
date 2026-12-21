import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import ts from "typescript";
import {
  resolveCalendarQuestion,
  calendarSourceCategory,
} from "../packages/contracts/dist/index.js";
import {
  allDayOnDate,
  parseDeviceAllDay,
} from "../apps/client/src/app/core/device-all-day.ts";

const holiday = (overrides = {}) => ({
  id: "2:8",
  title: "วันปิยมหาราช",
  calendar: "วันหยุดในไทย",
  start_date: "2026-10-23",
  end_date: "2026-10-24",
  ...overrides,
});

test("all-day dates retain the named date across Bangkok/UTC boundaries and exclusive ends", () => {
  const [item] = parseDeviceAllDay({ items: [holiday()] });
  assert.equal(allDayOnDate(item, "2026-10-22"), false);
  assert.equal(allDayOnDate(item, "2026-10-23"), true);
  assert.equal(allDayOnDate(item, "2026-10-24"), false);
  assert.equal(
    allDayOnDate(holiday({ end_date: "2026-10-26" }), "2026-10-25"),
    true,
  );
});

test("duplicate holiday subscriptions display once without collapsing distinct dates or titles", () => {
  const items = parseDeviceAllDay({
    items: [
      holiday(),
      holiday({ id: "7:245" }),
      holiday({ id: "18:100", title: "Chulalongkorn Day" }),
      holiday({ id: "2:38", start_date: "2025-10-23", end_date: "2025-10-24" }),
    ],
  });
  assert.equal(items.length, 3);
  assert.equal(
    items.filter(
      (item) =>
        item.title === "วันปิยมหาราช" && allDayOnDate(item, "2026-10-23"),
    ).length,
    1,
  );
});

test("invalid, reversed and oversized native results cannot produce fake dated events", () => {
  for (const value of [
    null,
    {},
    { items: [holiday({ start_date: "2026-02-30" })] },
    { items: [holiday({ end_date: "2026-10-23" })] },
    { items: [holiday({ id: "invalid" })] },
    { items: Array.from({ length: 1001 }, () => holiday()) },
  ])
    assert.throws(() => parseDeviceAllDay(value));
});

function signal(value) {
  const state = () => value;
  state.set = (next) => {
    value = next;
  };
  return state;
}

test("expanded recurring all-day instances preserve notes, occurrence dates and distinct descriptions", () => {
  const items = parseDeviceAllDay({
    items: [
      holiday({
        id: "4:61:1795910400000",
        title: "วันเกิด",
        calendar: "ส่วนตัว",
        description: "หมายเหตุ",
        start_date: "2026-11-29",
        end_date: "2026-11-30",
      }),
      holiday({
        id: "4:61:1827446400000",
        title: "วันเกิด",
        calendar: "ส่วนตัว",
        description: "หมายเหตุ",
        start_date: "2027-11-29",
        end_date: "2027-11-30",
      }),
      holiday({
        id: "19:142:1795910400000",
        title: "วันเกิด",
        calendar: "ส่วนตัว",
        description: "อีกคน",
        start_date: "2026-11-29",
        end_date: "2026-11-30",
      }),
    ],
  });
  assert.equal(items.length, 3);
  assert.equal(
    items.filter((item) => allDayOnDate(item, "2026-11-29")).length,
    2,
  );
  assert.equal(
    items.find((item) => item.description === "หมายเหตุ").description,
    "หมายเหตุ",
  );
  assert.throws(() =>
    parseDeviceAllDay({ items: [holiday({ description: 42 })] }),
  );
});
function service(read) {
  let reset;
  const source = fs.readFileSync(
    new URL(
      "../apps/client/src/app/core/device-all-day.service.ts",
      import.meta.url,
    ),
    "utf8",
  );
  const module = { exports: {} };
  const modules = {
    "@secretary/contracts": { resolveCalendarQuestion, calendarSourceCategory },
    "@angular/core": {
      Injectable: () => (value) => value,
      signal,
      effect: () => {},
      inject: () => ({
        onReset: (value) => {
          reset = value;
        },
      }),
    },
    "@capacitor/core": {
      Capacitor: { getPlatform: () => "android" },
      registerPlugin: () => ({ allDay: read, addListener: async () => ({}) }),
    },
    "@capacitor/app": { App: { addListener: async () => ({}) } },
    "./device-read-cache.service": { DeviceReadCacheService: class {} },
    "./phone-calendar.service": { PhoneCalendarService: class {} },
    "./device-all-day": { parseDeviceAllDay },
  };
  const js = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      experimentalDecorators: true,
    },
  }).outputText;
  new Function("require", "module", "exports", js)(
    (id) => modules[id],
    module,
    module.exports,
  );
  return {
    client: new module.exports.DeviceAllDayService(),
    reset: () => reset(),
  };
}

test("local calendar reads finish without a server, reject late month responses and clear after session reset", async () => {
  let resolve;
  let calls = 0;
  const pending = new Promise((done) => {
    resolve = done;
  });
  const { client, reset } = service(() =>
    ++calls === 1
      ? pending
      : Promise.resolve({
          items: [
            holiday({
              id: "2:9",
              title: "November",
              start_date: "2026-11-01",
              end_date: "2026-11-02",
            }),
          ],
        }),
  );
  const old = client.load("2026-10-01T00:00Z", "2026-11-01T00:00Z");
  await client.load("2026-11-01T00:00Z", "2026-12-01T00:00Z");
  resolve({ items: [holiday()] });
  await old;
  assert.equal(client.items()[0].title, "November");
  reset();
  assert.deepEqual(client.items(), []);
});

test("revoked read permission clears stale local events and explains the missing data", async () => {
  const { client } = service(async () => {
    throw Error("เปิดสิทธิ์อ่านปฏิทิน");
  });
  client.items.set([holiday()]);
  await client.load("2026-10-01T00:00Z", "2026-11-01T00:00Z");
  assert.deepEqual(client.items(), []);
  assert.match(client.error(), /สิทธิ์อ่านปฏิทิน/);
});

test("chat captures only requested categories without changing the calendar display", async () => {
  const { client } = service(async () => ({
    items: [
      holiday(),
      holiday({ id: "2:9", title: "Birthday", calendar: "วันเกิด" }),
    ],
  }));
  client.items.set([holiday({ title: "Displayed month" })]);
  const capture = await client.captureForQuestion(
    "วันหยุดวันที่ 2026-10-23",
    "Asia/Bangkok",
  );
  assert.equal(capture.status, "complete");
  assert.deepEqual(
    capture.items.map((item) => item.title),
    ["วันปิยมหาราช"],
  );
  assert.equal(client.items()[0].title, "Displayed month");
  assert.equal(
    await client.captureForQuestion("สวัสดี", "Asia/Bangkok"),
    undefined,
  );
});

test("chat distinguishes denied calendar access and rejects a capture across account reset", async () => {
  const denied = service(async () => {
    throw Error("permission denied");
  });
  const missing = await denied.client.captureForQuestion(
    "วันหยุดวันนี้",
    "Asia/Bangkok",
  );
  assert.equal(missing.status, "unavailable");
  let resolve;
  const pending = new Promise((done) => {
    resolve = done;
  });
  const { client, reset } = service(() => pending);
  const read = client.captureForQuestion("วันหยุดวันนี้", "Asia/Bangkok");
  reset();
  resolve({ items: [] });
  await assert.rejects(read, /เซสชันเปลี่ยน/);
});

test("large Thai calendar snapshots stay below relay limits and disclose truncation", async () => {
  const { client } = service(async () => ({
    items: Array.from({ length: 100 }, (_, index) =>
      holiday({
        id: `2:${index}`,
        title: "ก".repeat(195) + index,
        calendar: "วันหยุด" + "ก".repeat(490),
      }),
    ),
  }));
  const snapshot = await client.captureForQuestion(
    "วันหยุดวันที่ 2026-10-23",
    "Asia/Bangkok",
  );
  assert.equal(snapshot.status, "complete");
  assert.equal(snapshot.truncated, true);
  assert.ok(snapshot.items.length > 0 && snapshot.items.length < 100);
  assert.ok(Buffer.byteLength(JSON.stringify(snapshot), "utf8") <= 48 * 1024);
});
