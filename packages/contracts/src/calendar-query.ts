import { z } from "zod";

export const CalendarQuerySchema = z
  .object({
    start_date: z.iso.date(),
    end_date_exclusive: z.iso.date(),
    category: z.enum([
      "all",
      "holiday",
      "important",
      "work",
      "appointment",
      "other",
    ]),
  })
  .strict()
  .refine(
    (value) => {
      const days =
        (Date.parse(value.end_date_exclusive) - Date.parse(value.start_date)) /
        86400000;
      return days > 0 && days <= 62;
    },
    { message: "Calendar range must be 1 to 62 days, with an exclusive end." },
  );
export type CalendarQuery = z.infer<typeof CalendarQuerySchema>;

export const DeviceCalendarSnapshotSchema = z
  .object({
    start_date: z.iso.date(),
    end_date_exclusive: z.iso.date(),
    timezone: z.string().min(1).max(64),
    captured_at: z.iso.datetime(),
    status: z.enum(["complete", "unavailable"]),
    truncated: z.boolean(),
    items: z
      .array(
        z
          .object({
            title: z.string().trim().min(1).max(200),
            calendar: z.string().max(500),
            start_date: z.iso.date(),
            end_date: z.iso.date(),
          })
          .strict()
          .refine((item) => item.end_date > item.start_date),
      )
      .max(100),
  })
  .strict()
  .refine(
    (value) =>
      value.end_date_exclusive > value.start_date &&
      Date.parse(value.end_date_exclusive) - Date.parse(value.start_date) <=
        62 * 86400000 &&
      (value.status === "complete" || value.items.length === 0),
  );
export type DeviceCalendarSnapshot = z.infer<
  typeof DeviceCalendarSnapshotSchema
>;

export const CalendarRangeDataSchema = z
  .object({
    ...CalendarQuerySchema.shape,
    timezone: z.string().min(1).max(64),
    device_status: z.enum([
      "complete",
      "unavailable",
      "stale",
      "range_mismatch",
    ]),
    truncated: z.boolean(),
    items: z
      .array(
        z
          .object({
            title: z.string().min(1).max(200),
            date: z.iso.date(),
            category: z.enum([
              "holiday",
              "important",
              "work",
              "appointment",
              "other",
            ]),
            source: z.enum(["aria", "device"]),
            calendar: z.string().max(100).optional(),
          })
          .strict(),
      )
      .max(50),
  })
  .strict();
export type CalendarRangeData = z.infer<typeof CalendarRangeDataSchema>;

export const CALENDAR_RANGE_ARGUMENTS_SCHEMA = {
  type: "object",
  properties: {
    start_date: { type: "string", format: "date" },
    end_date_exclusive: { type: "string", format: "date" },
    category: {
      type: "string",
      enum: ["all", "holiday", "important", "work", "appointment", "other"],
    },
  },
  required: ["start_date", "end_date_exclusive", "category"],
  additionalProperties: false,
} as const;

export const CalendarToolDefinitionSchema = z
  .object({
    publicName: z.literal("get_calendar_range"),
    executorKey: z.literal("calendar.range.read"),
    schemaVersion: z.literal("1"),
    effect: z.literal("read"),
    argumentsSchema: z
      .object({
        type: z.literal("object"),
        properties: z
          .object({
            start_date: z
              .object({ type: z.literal("string"), format: z.literal("date") })
              .strict(),
            end_date_exclusive: z
              .object({ type: z.literal("string"), format: z.literal("date") })
              .strict(),
            category: z
              .object({
                type: z.literal("string"),
                enum: z.tuple([
                  z.literal("all"),
                  z.literal("holiday"),
                  z.literal("important"),
                  z.literal("work"),
                  z.literal("appointment"),
                  z.literal("other"),
                ]),
              })
              .strict(),
          })
          .strict(),
        required: z.tuple([
          z.literal("start_date"),
          z.literal("end_date_exclusive"),
          z.literal("category"),
        ]),
        additionalProperties: z.literal(false),
      })
      .strict(),
  })
  .strict();

export function calendarSourceCategory(
  calendar: string,
): "holiday" | "important" {
  return /วันหยุด|holidays?/iu.test(calendar) ? "holiday" : "important";
}

export function calendarDateAt(
  instant: string | Date,
  timezone: string,
): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(instant));
}
export function shiftCalendarDate(date: string, days: number): string {
  return new Date(Date.parse(date + "T12:00:00Z") + days * 86400000)
    .toISOString()
    .slice(0, 10);
}

/** Explicit personal-calendar lookups only; writes, negations and general explanations stay outside this tool. */
export function resolveCalendarQuestion(
  text: string,
  referenceNow: string | Date,
  timezone: string,
): CalendarQuery | null {
  const input = text.trim().toLowerCase();
  if (
    !/(?:วันหยุด|วันสำคัญ|ปฏิทิน|ตาราง|นัดหมาย|\bholidays?\b|\bcalendar\b|\bevents?\b)/iu.test(
      input,
    )
  )
    return null;
  if (
    /(?:ไม่ต้อง|อย่า|ห้าม|don't|do not)\s*(?:ดู|เช็ก|เช็ค|อ่าน|ค้น|check|read|look)|^(?:(?:ช่วย|กรุณา|รบกวน)\s*)?(?:เพิ่ม|สร้าง|แก้|ลบ|บันทึก|ตั้ง|เตือน|create|add|edit|delete|write|set)|(?:หมายถึงอะไร|explain)/iu.test(
      input,
    )
  )
    return null;
  const today = calendarDateAt(referenceNow, timezone);
  let start = today,
    end: string;
  const weekday = new Date(today + "T12:00:00Z").getUTCDay();
  if (
    /(?:สัปดาห์|อาทิตย์)\s*(?:นี้|หน้า|ที่แล้ว)|\b(?:this|next|last)\s+week\b/iu.test(
      input,
    ) &&
    !/วันอาทิตย์/u.test(input)
  ) {
    const offset = /(?:สัปดาห์|อาทิตย์)\s*หน้า|next\s+week/iu.test(input)
      ? 7
      : /(?:สัปดาห์|อาทิตย์)\s*ที่แล้ว|last\s+week/iu.test(input)
        ? -7
        : 0;
    start = shiftCalendarDate(today, -((weekday + 6) % 7) + offset);
    end = shiftCalendarDate(start, 7);
  } else if (/เดือนนี้|เดือนหน้า|\b(?:this|next)\s+month\b/iu.test(input)) {
    const date = new Date(today.slice(0, 7) + "-01T12:00:00Z");
    if (/เดือนหน้า|next\s+month/iu.test(input))
      date.setUTCMonth(date.getUTCMonth() + 1);
    start = date.toISOString().slice(0, 10);
    date.setUTCMonth(date.getUTCMonth() + 1);
    end = date.toISOString().slice(0, 10);
  } else if (/พรุ่งนี้|\btomorrow\b/iu.test(input)) {
    start = shiftCalendarDate(today, 1);
    end = shiftCalendarDate(start, 1);
  } else if (/วันนี้|\btoday\b/iu.test(input)) {
    end = shiftCalendarDate(start, 1);
  } else {
    const date = /\b(20\d{2}-\d{2}-\d{2})\b/u.exec(input)?.[1];
    if (!date || !z.iso.date().safeParse(date).success) return null;
    start = date;
    end = shiftCalendarDate(start, 1);
  }
  const category = /วันหยุด|\bholidays?\b/iu.test(input)
    ? "holiday"
    : /วันสำคัญ/iu.test(input)
      ? "important"
      : "all";
  return CalendarQuerySchema.parse({
    start_date: start,
    end_date_exclusive: end,
    category,
  });
}
