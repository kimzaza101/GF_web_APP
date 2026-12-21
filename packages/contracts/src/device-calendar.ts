import { z } from "zod";

export const DeviceCalendarDataSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().max(5000).nullable(),
    location: z.string().max(500).nullable(),
    start_at: z.iso.datetime({ offset: true }),
    end_at: z.iso.datetime({ offset: true }),
  })
  .strict()
  .refine((v) => Date.parse(v.end_at) > Date.parse(v.start_at));
export type DeviceCalendarData = z.infer<typeof DeviceCalendarDataSchema>;
export const DeviceCalendarNativeSchema = z
  .object({
    id: z.string().regex(/^\d{1,18}$/),
    aria_id: z.uuid().nullable(),
    data: DeviceCalendarDataSchema,
  })
  .strict();
export type DeviceCalendarNative = z.infer<typeof DeviceCalendarNativeSchema>;
export const DeviceCalendarSyncSchema = z
  .object({
    calendar_id: z.string().regex(/^\d{1,18}(?:\.[a-f0-9]{64})?$/),
    event_id: z.uuid().optional(),
    native: DeviceCalendarNativeSchema.nullable(),
    resolution: z
      .object({
        side: z.enum(["aria", "device"]),
        aria_version: z.number().int().positive(),
        native_hash: z.string().regex(/^[a-f0-9]{64}$/),
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine((v) => !!v.event_id || !!v.native);
export type DeviceCalendarSync = z.infer<typeof DeviceCalendarSyncSchema>;
export const DeviceCalendarResultSchema = z
  .object({
    event_id: z.uuid(),
    version: z.number().int().nonnegative(),
    status: z.enum(["linked", "write", "conflict", "missing"]),
    native_id: z.string().nullable(),
    aria: DeviceCalendarDataSchema.nullable(),
    native: DeviceCalendarDataSchema.nullable(),
  })
  .strict();
export type DeviceCalendarResult = z.infer<typeof DeviceCalendarResultSchema>;
export const DeviceCalendarManifestSchema = z
  .object({
    items: z
      .array(
        z
          .object({
            event_id: z.uuid(),
            native_id: z.string().nullable(),
            aria_hash: z.string().nullable(),
            base_hash: z.string().nullable(),
          })
          .strict(),
      )
      .max(100),
    next_cursor: z.uuid().nullable(),
  })
  .strict();

/** Explicit field order and UTC instants make device/server comparisons stable. */
export function calendarDataKey(data: DeviceCalendarData): string {
  return JSON.stringify([
    data.title.trim(),
    data.description || null,
    data.location || null,
    new Date(data.start_at).toISOString(),
    new Date(data.end_at).toISOString(),
  ]);
}

export function toDeviceCalendarData(event: {
  title: string;
  description: string | null;
  location: string | null;
  start_at: string;
  end_at: string | null;
}): DeviceCalendarData {
  return {
    title: event.title.trim(),
    description: event.description || null,
    location: event.location || null,
    start_at: new Date(event.start_at).toISOString(),
    end_at: new Date(
      event.end_at ?? Date.parse(event.start_at) + 3_600_000,
    ).toISOString(),
  };
}
