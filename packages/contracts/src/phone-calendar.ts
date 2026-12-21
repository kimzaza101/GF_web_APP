import { z } from "zod";

export const PhoneCalendarMonthSchema = z
  .string()
  .regex(/^(?:19|20|21)\d{2}-(?:0[1-9]|1[0-2])$/);
export const PhoneCalendarItemSchema = z
  .object({
    id: z.string().regex(/^\d{1,18}:\d{1,18}(?::-?\d{1,16})?$/),
    title: z.string().trim().min(1).max(200),
    calendar: z.string().max(500),
    description: z.string().max(5000).nullable().optional(),
    start_date: z.iso.date(),
    end_date: z.iso.date(),
  })
  .strict()
  .refine((item) => item.end_date > item.start_date);
export type PhoneCalendarItem = z.infer<typeof PhoneCalendarItemSchema>;

export const PhoneCalendarRequestSchema = z
  .object({
    month: PhoneCalendarMonthSchema,
    device_id: z.uuid().optional(),
  })
  .strict();
export const PhoneCalendarUploadSchema = z
  .object({
    month: PhoneCalendarMonthSchema,
    request_id: z.uuid(),
    captured_at: z.iso.datetime(),
    calendar_name: z.string().trim().min(1).max(200).nullable(),
    truncated: z.boolean(),
    items: z.array(PhoneCalendarItemSchema).max(1000),
  })
  .strict();
export type PhoneCalendarUpload = z.infer<typeof PhoneCalendarUploadSchema>;
export const PhoneCalendarPendingSchema = z
  .object({
    items: z
      .array(
        z
          .object({ request_id: z.uuid(), month: PhoneCalendarMonthSchema })
          .strict(),
      )
      .max(3),
  })
  .strict();
export const PhoneCalendarViewSchema = z
  .object({
    month: PhoneCalendarMonthSchema,
    sources: z
      .array(
        z
          .object({
            device_id: z.uuid(),
            calendar_name: z.string().max(200).nullable(),
            received_at: z.iso.datetime(),
          })
          .strict(),
      )
      .max(16),
    device_id: z.uuid().nullable(),
    pending: z.boolean(),
    snapshot: z
      .object({
        captured_at: z.iso.datetime(),
        received_at: z.iso.datetime(),
        truncated: z.boolean(),
        items: z.array(PhoneCalendarItemSchema).max(1000),
      })
      .strict()
      .nullable(),
  })
  .strict();
export type PhoneCalendarView = z.infer<typeof PhoneCalendarViewSchema>;
export const PHONE_CALENDAR_MAX_BYTES = 48 * 1024;

export function phoneCalendarRange(month: string): {
  start: number;
  end: number;
} {
  PhoneCalendarMonthSchema.parse(month);
  const [year, value] = month.split("-").map(Number);
  return { start: Date.UTC(year, value - 1, 1), end: Date.UTC(year, value, 1) };
}

/** Keep one relay request bounded and disclose incomplete source coverage. */
export function boundPhoneCalendarUpload(
  input: PhoneCalendarUpload,
): PhoneCalendarUpload {
  const result = PhoneCalendarUploadSchema.parse(input);
  const size = (value: PhoneCalendarUpload) =>
    new TextEncoder().encode(JSON.stringify(value)).byteLength;
  if (size(result) <= PHONE_CALENDAR_MAX_BYTES) return result;
  const items = result.items;
  result.truncated = true;
  let low = 0,
    high = items.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    result.items = items.slice(0, middle);
    if (size(result) <= PHONE_CALENDAR_MAX_BYTES) low = middle;
    else high = middle - 1;
  }
  result.items = items.slice(0, low);
  return result;
}
