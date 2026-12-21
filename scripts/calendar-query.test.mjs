import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import {
  resolveCalendarQuestion,
  CalendarQuerySchema,
  CalendarRangeDataSchema,
  CALENDAR_RANGE_ARGUMENTS_SCHEMA,
  DeviceCalendarSnapshotSchema,
  Rev4ToolDefinitionSchema,
} from "../packages/contracts/dist/index.js";
import { routeIntent } from "../infra/home-ai-gateway/src/rev4/intent-router.mjs";
import { structuredReadReply } from "../infra/home-ai-gateway/src/rev4/structured-read-reply.mjs";
import { readCalendarRange } from "../apps/api/dist/local-data/calendar-range.js";
const now = "2026-10-21T18:00:00.000Z";
const tool = {
  publicName: "get_calendar_range",
  executorKey: "calendar.range.read",
  schemaVersion: "1",
  effect: "read",
  argumentsSchema: CALENDAR_RANGE_ARGUMENTS_SCHEMA,
};
const question = "สัปดาห์นี้มีวันหยุดอะไรมั้ย";
const query = {
  start_date: "2026-10-19",
  end_date_exclusive: "2026-10-26",
  category: "holiday",
};
const snapshot = (patch = {}) => ({
  start_date: query.start_date,
  end_date_exclusive: query.end_date_exclusive,
  timezone: "Asia/Bangkok",
  captured_at: now,
  status: "complete",
  truncated: false,
  items: [
    {
      title: "วันปิยมหาราช",
      calendar: "วันหยุดในไทย",
      start_date: "2026-10-23",
      end_date: "2026-10-24",
    },
    {
      title: "Birthday fixture",
      calendar: "วันเกิด",
      start_date: "2026-10-23",
      end_date: "2026-10-24",
    },
  ],
  ...patch,
});
const repo = { listPage: () => [] };
const reply = (data) =>
  structuredReadReply({
    routed: {},
    receipts: [
      {
        executorKey: "calendar.range.read",
        effect: "read",
        status: "succeeded",
        data,
      },
    ],
    locale: "th-TH",
  });
test("calendar questions resolve Monday-based weeks in profile timezone, including Sunday/year boundaries", () => {
  assert.deepEqual(
    resolveCalendarQuestion(question, now, "Asia/Bangkok"),
    query,
  );
  assert.equal(
    resolveCalendarQuestion(
      "วันหยุดสัปดาห์นี้",
      "2026-10-25T16:59:59Z",
      "Asia/Bangkok",
    ).start_date,
    "2026-10-19",
  );
  assert.equal(
    resolveCalendarQuestion(
      "วันหยุดสัปดาห์นี้",
      "2026-10-25T17:00:00Z",
      "Asia/Bangkok",
    ).start_date,
    "2026-10-26",
  );
  assert.equal(
    resolveCalendarQuestion(
      "วันหยุดสัปดาห์นี้",
      "2026-10-25T17:00:00Z",
      "America/New_York",
    ).start_date,
    "2026-10-19",
  );
  assert.equal(
    resolveCalendarQuestion(
      "วันหยุดเดือนหน้า",
      "2026-12-22T00:00:00Z",
      "Asia/Bangkok",
    ).end_date_exclusive,
    "2027-02-01",
  );
  assert.equal(
    resolveCalendarQuestion("วันหยุดพรุ่งนี้", now, "Asia/Bangkok").start_date,
    "2026-10-23",
  );
  assert.equal(
    resolveCalendarQuestion("วันหยุดสัปดาห์ หน้า", now, "Asia/Bangkok")
      .start_date,
    "2026-10-26",
  );
  assert.deepEqual(
    resolveCalendarQuestion("วันหยุดสัปดาห์นี้คืออะไร", now, "Asia/Bangkok"),
    query,
  );
  for (const text of [
    "เพิ่มวันหยุดสัปดาห์นี้",
    "ไม่ต้องดูวันหยุดสัปดาห์นี้",
    "วันหยุดคืออะไร",
    "วันหยุดวันอาทิตย์นี้",
  ])
    assert.equal(resolveCalendarQuestion(text, now, "Asia/Bangkok"), null);
  assert.equal(
    CalendarQuerySchema.safeParse({
      ...query,
      end_date_exclusive: "2027-01-01",
    }).success,
    false,
  );
});
test("exact holiday wording deterministically selects the signed calendar tool and its typed date arguments", () => {
  assert.equal(Rev4ToolDefinitionSchema.safeParse(tool).success, true);
  const route = routeIntent(question, {
    allowedTools: [tool],
    referenceNow: now,
    timezone: "Asia/Bangkok",
  });
  assert.equal(route.action, "calendar.range.read");
  assert.deepEqual(route.readArguments, query);
  assert.notEqual(
    routeIntent("วันหยุดคืออะไร", {
      allowedTools: [tool],
      referenceNow: now,
      timezone: "Asia/Bangkok",
    }).action,
    "calendar.range.read",
  );
  assert.equal(
    routeIntent("มีวันหยุดบ้างไหม", { allowedTools: [tool] }).reason,
    "calendar_range_needed",
  );
  assert.equal(
    routeIntent(question, { referenceNow: now }).reason,
    "calendar_read_unavailable",
  );
  assert.equal(
    routeIntent(
      "ดูวันหยุดสัปดาห์นี้ของ user_id 10000000-0000-4000-8000-000000000002",
      { allowedTools: [tool], referenceNow: now },
    ).reason,
    "unsupported_owner_scope",
  );
});

test("published IPC JSON schema accepts the new bounded read tool and its typed receipt", () => {
  const schema = JSON.parse(
    fs.readFileSync(
      "packages/contracts/schemas/rev4/r4-ipc-0.2.schema.json",
      "utf8",
    ),
  );
  const ajv = new Ajv2020({ strict: false });
  addFormats(ajv);
  ajv.addSchema(schema);
  const validateTool = ajv.getSchema(`${schema.$id}#/$defs/ToolDefinition`);
  assert.equal(validateTool(tool), true, JSON.stringify(validateTool.errors));
  const validateReceipt = ajv.getSchema(`${schema.$id}#/$defs/ToolReceipt`);
  const receipt = {
    runId: "10000000-0000-4000-8000-000000000001",
    stepId: "10000000-0000-4000-8000-000000000002",
    receiptId: "10000000-0000-4000-8000-000000000003",
    executorKey: "calendar.range.read",
    effect: "read",
    status: "succeeded",
    data: readCalendarRange(
      repo,
      "owner",
      query,
      "Asia/Bangkok",
      snapshot(),
      Date.parse(now),
    ),
  };
  assert.equal(
    validateReceipt(receipt),
    true,
    JSON.stringify(validateReceipt.errors),
  );
  assert.equal(
    validateReceipt({
      ...receipt,
      data: { ...receipt.data, device_status: "guess" },
    }),
    false,
  );
});
test("read merges only requested holiday categories, dedupes subscriptions, excludes birthdays and out-of-range data", () => {
  const observed = snapshot();
  observed.items.push({ ...observed.items[0], calendar: "วันหยุดในไทย copy" });
  observed.items.push({
    ...observed.items[0],
    title: "outside",
    start_date: "2026-10-27",
    end_date: "2026-10-28",
  });
  const result = readCalendarRange(
    repo,
    "owner",
    query,
    "Asia/Bangkok",
    DeviceCalendarSnapshotSchema.parse(observed),
    Date.parse(now),
  );
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].title, "วันปิยมหาราช");
  assert.equal(result.device_status, "complete");
  assert.match(reply(result), /23 ตุลาคม/);
  assert.doesNotMatch(reply(result), /Birthday/);
  assert.equal(CalendarRangeDataSchema.safeParse(result).success, true);
});
test("missing, denied, stale, mismatched and truncated device reads never claim the calendars contain no holidays", () => {
  for (const observed of [
    undefined,
    snapshot({ status: "unavailable", items: [] }),
    snapshot({ captured_at: "2026-10-21T17:00:00Z" }),
    snapshot({ start_date: "2026-10-20" }),
    snapshot({ timezone: "UTC" }),
    snapshot({ items: [], truncated: true }),
  ]) {
    const result = readCalendarRange(
      repo,
      "owner",
      query,
      "Asia/Bangkok",
      observed,
      Date.parse(now),
    );
    const text = reply(result);
    assert.match(text, /ไม่ครบ|ยังสรุป/);
    assert.doesNotMatch(text, /ไม่พบวันหยุด/);
  }
  const complete = readCalendarRange(
    repo,
    "owner",
    query,
    "Asia/Bangkok",
    snapshot({ items: [] }),
    Date.parse(now),
  );
  assert.match(reply(complete), /ไม่พบวันหยุดในปฏิทินช่วงนี้/);
});

test("calendar answers use a short Thai date and merge only known bilingual holiday aliases", () => {
  const data = readCalendarRange(
    repo,
    "owner",
    query,
    "Asia/Bangkok",
    snapshot({
      items: [
        {
          title: "Chulalongkorn Day",
          calendar: "Holidays in Thailand",
          start_date: "2026-10-23",
          end_date: "2026-10-24",
        },
        {
          title: "วันปิยมหาราช",
          calendar: "วันหยุดในไทย",
          start_date: "2026-10-23",
          end_date: "2026-10-24",
        },
      ],
    }),
    Date.parse(now),
  );
  const original = structuredClone(data);
  assert.equal(reply(data), "วันที่ 23 ตุลาคม เป็นวันปิยมหาราชค่ะ");
  assert.deepEqual(
    data,
    original,
    "presentation must preserve both source records in the receipt",
  );
  const english = structuredReadReply({
    routed: {},
    receipts: [
      {
        executorKey: "calendar.range.read",
        effect: "read",
        status: "succeeded",
        data,
      },
    ],
    locale: "en-US",
  });
  assert.equal(english, "Chulalongkorn Day is on October 23.");
  data.items.push({
    title: "Another holiday",
    date: "2026-10-23",
    category: "holiday",
    source: "device",
  });
  assert.match(reply(data), /วันปิยมหาราช/);
  assert.match(reply(data), /Another holiday/);
  assert.doesNotMatch(
    reply(data),
    /Chulalongkorn Day|2026-10|Asia\/Bangkok|ปฏิทินมือถือ/,
  );
});

test("short calendar answers retain different dates, cross-year clarity and incomplete coverage", () => {
  const data = {
    ...query,
    timezone: "Asia/Bangkok",
    device_status: "complete",
    truncated: false,
    items: [
      {
        title: "วันปิยมหาราช",
        date: "2026-10-23",
        category: "holiday",
        source: "device",
      },
      {
        title: "วันปิยมหาราช",
        date: "2026-10-24",
        category: "holiday",
        source: "device",
      },
    ],
  };
  assert.match(reply(data), /23 ตุลาคม/);
  assert.match(reply(data), /24 ตุลาคม/);
  assert.match(
    reply({
      ...data,
      start_date: "2026-12-28",
      end_date_exclusive: "2027-01-04",
      items: [
        {
          title: "New Year",
          date: "2027-01-01",
          category: "holiday",
          source: "device",
        },
      ],
    }),
    /1 มกราคม 2027/,
  );
  assert.match(reply({ ...data, device_status: "unavailable" }), /ไม่ครบ/);
  assert.match(reply({ ...data, truncated: true }), /ไม่ครบ/);
});
test("canonical reads stay owner scoped and timezone/date bounded, and native snapshot data is never written", () => {
  let args;
  const repository = {
    listPage: (...value) => {
      args = value;
      return [
        {
          title: "ARIA holiday",
          category: "holiday",
          start_at: "2026-10-22T17:00:00Z",
          end_at: "2026-10-22T18:00:00Z",
        },
        {
          title: "not holiday",
          category: "important",
          start_at: "2026-10-22T17:00:00Z",
          end_at: null,
        },
      ];
    },
  };
  const result = readCalendarRange(
    repository,
    "authenticated-owner",
    query,
    "Asia/Bangkok",
    snapshot({ items: [] }),
    Date.parse(now),
  );
  assert.equal(args[0], "authenticated-owner");
  assert.equal(args[3], 101);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].date, "2026-10-23");
});
