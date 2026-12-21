import {
  calendarDateAt,
  calendarSourceCategory,
  type CalendarQuery,
  type CalendarRangeData,
  type DeviceCalendarSnapshot,
} from "@secretary/contracts";
import type { EventsRepository } from "./events.repository.js";

/** Run-bound read data only; device observations never become canonical events. */
export function readCalendarRange(
  repository: EventsRepository,
  ownerId: string,
  query: CalendarQuery,
  timezone: string,
  snapshot?: DeviceCalendarSnapshot,
  now = Date.now(),
): CalendarRangeData {
  const start = new Date(
    Date.parse(query.start_date + "T00:00:00Z") - 86400000,
  ).toISOString();
  const end = new Date(
    Date.parse(query.end_date_exclusive + "T00:00:00Z") + 86400000,
  ).toISOString();
  const rows = repository.listPage(ownerId, start, end, 101);
  let truncated = rows.length > 100;
  const items: CalendarRangeData["items"] = [];
  for (const row of rows.slice(0, 100)) {
    const category = row.category ?? "appointment";
    const first = calendarDateAt(row.start_at, timezone);
    const last = calendarDateAt(
      row.end_at ? new Date(Date.parse(row.end_at) - 1) : row.start_at,
      timezone,
    );
    if (
      first >= query.end_date_exclusive ||
      last < query.start_date ||
      (query.category !== "all" && category !== query.category)
    )
      continue;
    items.push({
      title: row.title,
      date: first < query.start_date ? query.start_date : first,
      category,
      source: "aria",
    });
  }
  let device_status: CalendarRangeData["device_status"] = "unavailable";
  if (snapshot?.status === "complete") {
    if (
      snapshot.start_date !== query.start_date ||
      snapshot.end_date_exclusive !== query.end_date_exclusive ||
      snapshot.timezone !== timezone
    )
      device_status = "range_mismatch";
    else if (
      now - Date.parse(snapshot.captured_at) > 120000 ||
      Date.parse(snapshot.captured_at) > now + 30000
    )
      device_status = "stale";
    else {
      device_status = "complete";
      truncated ||= snapshot.truncated;
      for (const item of snapshot.items) {
        const category = calendarSourceCategory(item.calendar);
        if (
          item.start_date >= query.end_date_exclusive ||
          item.end_date <= query.start_date ||
          (query.category !== "all" && category !== query.category)
        )
          continue;
        items.push({
          title: item.title,
          date:
            item.start_date < query.start_date
              ? query.start_date
              : item.start_date,
          category,
          source: "device",
          calendar: item.calendar.slice(0, 100),
        });
      }
    }
  }
  const unique = [
    ...new Map(
      items.map((item) => [
        JSON.stringify([
          item.title.normalize("NFC").trim(),
          item.date,
          item.category,
        ]),
        item,
      ]),
    ).values(),
  ].sort(
    (a, b) =>
      a.date.localeCompare(b.date) || a.title.localeCompare(b.title, "th"),
  );
  if (unique.length > 50) truncated = true;
  const data: CalendarRangeData = {
    ...query,
    timezone,
    device_status,
    truncated,
    items: unique.slice(0, 50),
  };
  // Keep the typed receipt below the existing 16 KiB tool budget.
  while (
    Buffer.byteLength(JSON.stringify(data), "utf8") > 12000 &&
    data.items.length
  ) {
    data.items.pop();
    data.truncated = true;
  }
  return data;
}
