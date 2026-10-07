import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(
  new URL("../apps/client/src/app/calendar/calendar-time.ts", import.meta.url),
  "utf8",
);
const { outputText } = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022,
  },
});
const calendarTime = await import(
  `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`
);

test("Calendar converts profile-zone local input to an offset-aware instant", () => {
  assert.equal(
    calendarTime.zonedDateTimeToIso("2026-01-15T09:00", "Asia/Bangkok"),
    "2026-01-15T02:00:00.000Z",
  );
});

test("Calendar rejects missing and ambiguous local times around DST changes", () => {
  assert.throws(
    () =>
      calendarTime.zonedDateTimeToIso("2026-03-08T02:30", "America/New_York"),
    /does not exist/u,
  );
  assert.throws(
    () =>
      calendarTime.zonedDateTimeToIso("2026-11-01T01:30", "America/New_York"),
    /occurs twice/u,
  );
});

test("Calendar day bounds follow 23-hour and 25-hour DST days", () => {
  const spring = calendarTime.zonedDayBounds("2026-03-08", "America/New_York");
  const autumn = calendarTime.zonedDayBounds("2026-11-01", "America/New_York");
  assert.equal(spring.end - spring.start, 23 * 60 * 60 * 1000);
  assert.equal(autumn.end - autumn.start, 25 * 60 * 60 * 1000);
});

test("Calendar month grid includes six Monday-first weeks", () => {
  const days = calendarTime.buildCalendarGrid(2026, 10);
  assert.equal(days.length, 42);
  assert.equal(new Date(`${days[0].key}T00:00:00Z`).getUTCDay(), 1);
  assert.ok(days.some((day) => day.key === "2026-10-01" && day.inMonth));
});
