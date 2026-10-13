import { z } from "zod";

export const ReminderStatusSchema = z.enum(["pending", "fired", "cancelled"]);
export type ReminderStatus = z.infer<typeof ReminderStatusSchema>;
export const ReminderTargetTypeSchema = z.enum(["task", "event", "note"]);
export type ReminderTargetType = z.infer<typeof ReminderTargetTypeSchema>;

export const ReminderSchema = z
  .object({
    id: z.uuid(),
    user_id: z.uuid(),
    title: z.string().trim().min(1).max(240),
    remind_at: z.iso.datetime({ offset: true }),
    status: ReminderStatusSchema,
    target_type: ReminderTargetTypeSchema.nullable(),
    target_id: z.uuid().nullable(),
    created_at: z.iso.datetime({ offset: true }),
    updated_at: z.iso.datetime({ offset: true }),
  })
  .strict();

export type Reminder = z.infer<typeof ReminderSchema>;

export const ReminderListSchema = z.array(ReminderSchema).max(100);

export const ReminderCreateSchema = z
  .object({
    title: z.string().trim().min(1).max(240),
    remind_at: z.iso.datetime({ offset: true }),
    target_type: ReminderTargetTypeSchema.optional(),
    target_id: z.uuid().optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (Boolean(value.target_type) !== Boolean(value.target_id)) {
      context.addIssue({
        code: "custom",
        message: "target_type and target_id must be supplied together.",
        path: [value.target_type ? "target_id" : "target_type"],
      });
    }
  });

export type ReminderCreate = z.infer<typeof ReminderCreateSchema>;

export const ReminderListQuerySchema = z
  .object({ status: ReminderStatusSchema.optional() })
  .strict();

export type ReminderListQuery = z.infer<typeof ReminderListQuerySchema>;
