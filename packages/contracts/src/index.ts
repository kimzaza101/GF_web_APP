import { z } from "zod";

export const ApiHealthResponseSchema = z
  .object({
    status: z.literal("ok"),
    service: z.literal("api"),
    timestamp: z.iso.datetime({ offset: true }),
  })
  .strict();

export type ApiHealthResponse = z.infer<typeof ApiHealthResponseSchema>;

export const ApiErrorSchema = z
  .object({
    error: z
      .object({
        code: z.string().min(1),
        message: z.string().min(1),
        request_id: z.uuid(),
        details: z.record(z.string(), z.unknown()).optional(),
      })
      .strict(),
  })
  .strict();

export type ApiError = z.infer<typeof ApiErrorSchema>;

const IanaTimezoneSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine(
    (timezone) => {
      try {
        new Intl.DateTimeFormat("en-US", { timeZone: timezone });
        return true;
      } catch {
        return false;
      }
    },
    { message: "timezone must be a valid IANA timezone." },
  );

const LocaleSchema = z
  .string()
  .trim()
  .min(2)
  .max(35)
  .refine(
    (locale) => {
      try {
        return Intl.getCanonicalLocales(locale).length === 1;
      } catch {
        return false;
      }
    },
    { message: "locale must be a valid BCP 47 locale." },
  );

export const ProfileSchema = z
  .object({
    id: z.uuid(),
    display_name: z.string().min(1).max(80).nullable(),
    avatar_url: z.url().nullable(),
    timezone: IanaTimezoneSchema,
    locale: LocaleSchema,
    created_at: z.iso.datetime({ offset: true }),
    updated_at: z.iso.datetime({ offset: true }),
  })
  .strict();

export type Profile = z.infer<typeof ProfileSchema>;

export const ProfilePatchSchema = z
  .object({
    display_name: z.string().trim().min(1).max(80).nullable().optional(),
    timezone: IanaTimezoneSchema.optional(),
    locale: LocaleSchema.optional(),
  })
  .strict()
  .refine((patch) => Object.keys(patch).length > 0, {
    message: "At least one profile field is required.",
  });

export type ProfilePatch = z.infer<typeof ProfilePatchSchema>;

export const TaskStatusSchema = z.enum(["todo", "doing", "done"]);
export const TaskPrioritySchema = z.enum(["low", "medium", "high"]);

const TaskDateFields = {
  due_date: z.iso.date().nullable(),
  due_at: z.iso.datetime({ offset: true }).nullable(),
};

export const TaskSchema = z
  .object({
    id: z.uuid(),
    user_id: z.uuid(),
    title: z.string().trim().min(1).max(200),
    description: z.string().max(5000).nullable(),
    status: TaskStatusSchema,
    priority: TaskPrioritySchema,
    ...TaskDateFields,
    completed_at: z.iso.datetime({ offset: true }).nullable(),
    version: z.number().int().positive(),
    created_at: z.iso.datetime({ offset: true }),
    updated_at: z.iso.datetime({ offset: true }),
  })
  .strict()
  .superRefine((task, context) => {
    if (task.due_date !== null && task.due_at !== null) {
      context.addIssue({
        code: "custom",
        message: "A task may use a date or a timestamp, not both.",
        path: ["due_date"],
      });
    }
    if (task.status === "done" && task.completed_at === null) {
      context.addIssue({
        code: "custom",
        message: "Completed tasks require completed_at.",
        path: ["completed_at"],
      });
    }
    if (task.status !== "done" && task.completed_at !== null) {
      context.addIssue({
        code: "custom",
        message: "Open tasks must not have completed_at.",
        path: ["completed_at"],
      });
    }
  });

export type Task = z.infer<typeof TaskSchema>;
export type TaskStatus = z.infer<typeof TaskStatusSchema>;
export type TaskPriority = z.infer<typeof TaskPrioritySchema>;

export const TaskListResponseSchema = z
  .object({
    items: z.array(TaskSchema),
    next_cursor: z.string().min(1).nullable(),
  })
  .strict();

export type TaskListResponse = z.infer<typeof TaskListResponseSchema>;

export const TaskListQuerySchema = z
  .object({
    status: TaskStatusSchema.optional(),
    priority: TaskPrioritySchema.optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    cursor: z.string().trim().min(1).max(512).optional(),
  })
  .strict();

export type TaskListQuery = z.infer<typeof TaskListQuerySchema>;

export const TaskCreateSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().max(5000).nullable().optional(),
    priority: TaskPrioritySchema.optional(),
    due_date: z.iso.date().nullable().optional(),
    due_at: z.iso.datetime({ offset: true }).nullable().optional(),
  })
  .strict()
  .superRefine((task, context) => {
    if (task.due_date != null && task.due_at != null) {
      context.addIssue({
        code: "custom",
        message: "Choose either due_date or due_at.",
        path: ["due_date"],
      });
    }
  });

export const TaskPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    description: z.string().max(5000).nullable().optional(),
    status: TaskStatusSchema.optional(),
    priority: TaskPrioritySchema.optional(),
    due_date: z.iso.date().nullable().optional(),
    due_at: z.iso.datetime({ offset: true }).nullable().optional(),
    expected_version: z.number().int().positive().optional(),
  })
  .strict()
  .refine(
    (patch) => Object.keys(patch).some((key) => key !== "expected_version"),
    {
      message: "At least one field is required.",
    },
  )
  .superRefine((task, context) => {
    if (task.due_date != null && task.due_at != null) {
      context.addIssue({
        code: "custom",
        message: "Choose either due_date or due_at.",
        path: ["due_date"],
      });
    }
  });

export type TaskCreate = z.infer<typeof TaskCreateSchema>;
export type TaskPatch = z.infer<typeof TaskPatchSchema>;

export const EventCreateSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().max(5000).nullable().optional(),
    start_at: z.iso.datetime({ offset: true }),
    end_at: z.iso.datetime({ offset: true }).nullable().optional(),
    location: z.string().max(500).nullable().optional(),
  })
  .strict()
  .superRefine((event, context) => {
    if (
      event.end_at &&
      Date.parse(event.end_at) <= Date.parse(event.start_at)
    ) {
      context.addIssue({
        code: "custom",
        message: "end_at must be later than start_at.",
        path: ["end_at"],
      });
    }
  });

export const NoteCreateSchema = z
  .object({
    title: z.string().trim().max(200).nullable().optional(),
    content: z.string().trim().min(1).max(20000),
  })
  .strict();

export const ApiRoutes = {
  health: "/health",
  profile: "/auth/profile",
  aiHealth: "/ai/health",
  aiChat: "/ai/chat",
  tasks: "/tasks",
  events: "/events",
  notes: "/notes",
} as const;
