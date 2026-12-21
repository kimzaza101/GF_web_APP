import { z } from "zod";
export * from "./calendar-query.js";
export * from "./phone-calendar.js";

export {
  ReminderCreateSchema,
  ReminderListSchema,
  ReminderListQuerySchema,
  ReminderSchema,
  ReminderStatusSchema,
  ReminderTargetTypeSchema,
  type Reminder,
  type ReminderCreate,
  type ReminderListQuery,
  type ReminderStatus,
  type ReminderTargetType,
} from "./reminders.js";

export { Rev4CoreEventSchema, type Rev4CoreEvent } from "./rev4-events.js";
export {
  REV4_AUDIO_OBJECT_MAX_BYTES,
  REV4_AUDIO_RELAY_CHUNK_BYTES,
  Rev4AudioRelayChunkSchema,
  type Rev4AudioRelayChunk,
} from "./rev4-audio.js";
export {
  Rev4CoreInputSchema,
  Rev4ToolDefinitionSchema,
  type Rev4CoreInput,
  type Rev4ToolDefinition,
} from "./rev4-core.js";
export {
  DevicePairingCodeSchema,
  DeviceSessionListSchema,
  DeviceSessionRevokeResponseSchema,
  DeviceSessionSchema,
  DeviceSessionSummarySchema,
  type DevicePairingCode,
  type DeviceSession,
  type DeviceSessionSummary,
} from "./device-sessions.js";
export {
  Rev4ConversationListSchema,
  Rev4ConversationDeleteResponseSchema,
  Rev4RecoveryTombstonePageSchema,
  Rev4RecoveryTombstoneReleaseRequestSchema,
  Rev4RecoveryTombstoneReleaseResponseSchema,
  Rev4RecoveryTombstoneSchema,
  Rev4ConversationActiveRunResponseSchema,
  Rev4ConversationActiveRunSchema,
  Rev4ConversationMessageListSchema,
  Rev4ConversationMessageSchema,
  Rev4ConversationSummarySchema,
  Rev4RunCancelResponseSchema,
  Rev4RunEventBatchSchema,
  Rev4RunSubmitResponseSchema,
  Rev4RunStatusSchema,
  REV4_RELAY_EVENT_BATCH_MAX_ITEMS,
  type Rev4ConversationMessage,
  type Rev4ConversationActiveRun,
  type Rev4ConversationDeleteResponse,
  type Rev4ConversationSummary,
  type Rev4RecoveryTombstone,
  type Rev4RunCancelResponse,
  type Rev4RunEventBatch,
  type Rev4RunSubmitResponse,
  type Rev4RunStatus,
} from "./rev4-conversations.js";
export {
  Rev4AgendaTodayDataSchema,
  Rev4TasksTodayDataSchema,
  Rev4EventsTodayDataSchema,
  Rev4ExecuteToolRequestSchema,
  Rev4RunGrantSchema,
  Rev4ToolProposalSchema,
  Rev4ToolReceiptSchema,
  Rev4MemoryStageRequestSchema,
  Rev4MemoryStageReceiptSchema,
  Rev4MemoryAutoStoreRequestSchema,
  Rev4MemoryAutoStoreReceiptSchema,
  Rev4AudioPublishRequestSchema,
  Rev4AudioPublishReceiptSchema,
  Rev4VectorMemoryCandidateSchema,
  Rev4VectorMemorySearchRequestSchema,
  Rev4VectorMemorySearchResponseSchema,
  Rev4DocumentSearchRequestSchema,
  Rev4DocumentSearchItemSchema,
  Rev4DocumentSearchResponseSchema,
  type Rev4AgendaTodayData,
  type Rev4TasksTodayData,
  type Rev4EventsTodayData,
  type Rev4ExecuteToolRequest,
  type Rev4RunGrant,
  type Rev4ToolReceipt,
  type Rev4ToolProposal,
  type Rev4MemoryStageRequest,
  type Rev4MemoryStageReceipt,
  type Rev4MemoryAutoStoreRequest,
  type Rev4MemoryAutoStoreReceipt,
  type Rev4AudioPublishRequest,
  type Rev4AudioPublishReceipt,
  type Rev4VectorMemoryCandidate,
  type Rev4VectorMemorySearchRequest,
  type Rev4VectorMemorySearchResponse,
  type Rev4DocumentSearchRequest,
  type Rev4DocumentSearchResponse,
} from "./rev4-system-port.js";

export const ApiHealthResponseSchema = z
  .object({
    status: z.literal("ok"),
    service: z.literal("api"),
    timestamp: z.iso.datetime({ offset: true }),
  })
  .strict();

export type ApiHealthResponse = z.infer<typeof ApiHealthResponseSchema>;

export const ApiReadinessResponseSchema = z
  .object({
    status: z.literal("ready"),
    service: z.literal("api"),
    checks: z
      .object({
        localDatabase: z.literal("ok"),
      })
      .strict(),
    timestamp: z.iso.datetime({ offset: true }),
  })
  .strict();

export type ApiReadinessResponse = z.infer<typeof ApiReadinessResponseSchema>;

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

export const EventCategorySchema = z.enum([
  "work",
  "appointment",
  "important",
  "holiday",
  "other",
]);
export type EventCategory = z.infer<typeof EventCategorySchema>;

export const EventSchema = z
  .object({
    id: z.uuid(),
    user_id: z.uuid(),
    title: z.string().trim().min(1).max(200),
    category: EventCategorySchema.optional(),
    description: z.string().max(5000).nullable(),
    start_at: z.iso.datetime({ offset: true }),
    end_at: z.iso.datetime({ offset: true }).nullable(),
    location: z.string().max(500).nullable(),
    version: z.number().int().positive(),
    created_at: z.iso.datetime({ offset: true }),
    updated_at: z.iso.datetime({ offset: true }),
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

export type Event = z.infer<typeof EventSchema>;
export * from "./device-calendar.js";

export const EventCreateSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    category: EventCategorySchema.optional(),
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

export const EventPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    category: EventCategorySchema.optional(),
    description: z.string().max(5000).nullable().optional(),
    start_at: z.iso.datetime({ offset: true }).optional(),
    end_at: z.iso.datetime({ offset: true }).nullable().optional(),
    location: z.string().max(500).nullable().optional(),
    expected_version: z.number().int().positive().optional(),
  })
  .strict()
  .refine(
    (patch) => Object.keys(patch).some((key) => key !== "expected_version"),
    { message: "At least one event field is required." },
  )
  .superRefine((event, context) => {
    if (
      event.start_at &&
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

export const EventListQuerySchema = z
  .object({
    start_at: z.iso.datetime({ offset: true }),
    end_at: z.iso.datetime({ offset: true }),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    cursor: z.string().trim().min(1).max(512).optional(),
  })
  .strict()
  .refine((query) => Date.parse(query.end_at) > Date.parse(query.start_at), {
    message: "end_at must be later than start_at.",
    path: ["end_at"],
  });

export const EventListResponseSchema = z
  .object({
    items: z.array(EventSchema),
    next_cursor: z.string().min(1).nullable(),
  })
  .strict();

export type EventCreate = z.infer<typeof EventCreateSchema>;
export type EventPatch = z.infer<typeof EventPatchSchema>;
export type EventListQuery = z.infer<typeof EventListQuerySchema>;
export type EventListResponse = z.infer<typeof EventListResponseSchema>;

export const NoteSchema = z
  .object({
    id: z.uuid(),
    user_id: z.uuid(),
    title: z.string().max(200).nullable(),
    content: z.string().trim().min(1).max(20000),
    version: z.number().int().positive(),
    created_at: z.iso.datetime({ offset: true }),
    updated_at: z.iso.datetime({ offset: true }),
  })
  .strict();

export type Note = z.infer<typeof NoteSchema>;

export const NoteCreateSchema = z
  .object({
    title: z.string().trim().max(200).nullable().optional(),
    content: z.string().trim().min(1).max(20000),
  })
  .strict();

export const NotePatchSchema = z
  .object({
    title: z.string().trim().max(200).nullable().optional(),
    content: z.string().trim().min(1).max(20000).optional(),
    expected_version: z.number().int().positive().optional(),
  })
  .strict()
  .refine(
    (patch) => Object.keys(patch).some((key) => key !== "expected_version"),
    { message: "At least one note field is required." },
  );

export const NoteListQuerySchema = z
  .object({
    query: z.string().trim().max(100).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    cursor: z.string().trim().min(1).max(512).optional(),
  })
  .strict();

export const NoteListResponseSchema = z
  .object({
    items: z.array(NoteSchema),
    next_cursor: z.string().min(1).nullable(),
  })
  .strict();

export type NoteCreate = z.infer<typeof NoteCreateSchema>;
export type NotePatch = z.infer<typeof NotePatchSchema>;
export type NoteListQuery = z.infer<typeof NoteListQuerySchema>;
export type NoteListResponse = z.infer<typeof NoteListResponseSchema>;

export const ApiRoutes = {
  health: "/health",
  readiness: "/ready",
  profile: "/auth/profile",
  aiHealth: "/ai/health",
  aiChat: "/ai/chat",
  tasks: "/tasks",
  events: "/events",
  notes: "/notes",
  reminders: "/reminders",
  systemData: "/system-data/v1",
  localFiles: "/system-data/v1/files",
  personalMemory: "/system-data/v1/memory",
  personalMemoryPreferences: "/system-data/v1/memory/preferences",
  deviceSessions: "/device-sessions",
  conversations: "/conversations",
  recoveryTombstones: "/conversations/recovery/tombstones",
  runs: "/runs",
} as const;

export * from "./personal-memory.js";
export * from "./personal-memory-preferences.js";
export * from "./personal-memory-auto.js";
export * from "./local-files.js";
export * from "./rev4-connectors.js";
export * from "./rev4-write-tools.js";
