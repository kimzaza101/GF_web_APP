import { z } from "zod";

const Uuid = z.uuid();
const UtcTimestamp = z.iso.datetime();
const DateOnly = z.iso.date();
const DateTimeWithOffset = z.iso.datetime({ offset: true });
const TaskPriority = z.enum(["low", "medium", "high"]);
const TaskStatus = z.enum(["todo", "doing", "done"]);

export const Rev4WriteExecutorKeySchema = z.enum([
  "tasks.create",
  "tasks.update",
  "tasks.complete",
  "events.create",
  "events.update",
  "notes.create",
  "notes.update",
]);
export type Rev4WriteExecutorKey = z.infer<typeof Rev4WriteExecutorKeySchema>;

export const Rev4TaskCreateInputSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().max(5000).nullable().optional(),
    priority: TaskPriority.optional(),
    due_date: DateOnly.nullable().optional(),
    due_at: DateTimeWithOffset.nullable().optional(),
    idempotency_key: Uuid.optional(),
  })
  .strict()
  .refine((data) => !(data.due_date != null && data.due_at != null), {
    message: "A task may use due_date or due_at, not both.",
    path: ["due_date"],
  });

export const Rev4TaskCompleteInputSchema = z
  .object({
    id: Uuid,
    expected_version: z.number().int().positive(),
  })
  .strict();

export const Rev4TaskUpdatePatchSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    description: z.string().max(5000).nullable().optional(),
    status: TaskStatus.optional(),
    priority: TaskPriority.optional(),
    due_date: DateOnly.nullable().optional(),
    due_at: DateTimeWithOffset.nullable().optional(),
  })
  .strict()
  .refine((patch) => Object.keys(patch).length > 0, {
    message: "At least one task patch field is required.",
  })
  .refine((patch) => !(patch.due_date != null && patch.due_at != null), {
    message: "A task patch may set due_date or due_at, not both.",
    path: ["due_date"],
  });

export const Rev4TaskUpdateInputSchema = z
  .object({
    id: Uuid,
    expected_version: z.number().int().positive(),
    patch: Rev4TaskUpdatePatchSchema,
  })
  .strict();

export const Rev4EventCreateInputSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().max(5000).nullable().optional(),
    start_at: DateTimeWithOffset,
    end_at: DateTimeWithOffset.nullable().optional(),
    location: z.string().max(240).nullable().optional(),
  })
  .strict()
  .refine(
    (event) =>
      event.end_at == null ||
      Date.parse(event.end_at) >= Date.parse(event.start_at),
    {
      message: "end_at must be at or after start_at.",
      path: ["end_at"],
    },
  );

export const Rev4EventUpdatePatchSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    description: z.string().max(5000).nullable().optional(),
    start_at: DateTimeWithOffset.optional(),
    end_at: DateTimeWithOffset.nullable().optional(),
    location: z.string().max(240).nullable().optional(),
  })
  .strict()
  .refine((patch) => Object.keys(patch).length > 0, {
    message: "At least one event patch field is required.",
  });

export const Rev4EventUpdateInputSchema = z
  .object({
    id: Uuid,
    expected_version: z.number().int().positive(),
    patch: Rev4EventUpdatePatchSchema,
  })
  .strict();

export const Rev4NoteCreateInputSchema = z
  .object({
    title: z.string().trim().max(200).nullable().optional(),
    content: z.string().trim().min(1).max(20000),
  })
  .strict();

export const Rev4NoteUpdatePatchSchema = z
  .object({
    title: z.string().trim().max(200).nullable().optional(),
    content: z.string().trim().min(1).max(20000).optional(),
  })
  .strict()
  .refine((patch) => Object.keys(patch).length > 0, {
    message: "At least one note patch field is required.",
  });

export const Rev4NoteUpdateInputSchema = z
  .object({
    id: Uuid,
    expected_version: z.number().int().positive(),
    patch: Rev4NoteUpdatePatchSchema,
  })
  .strict();

const WriteArgumentsSchemaObject = z
  .object({
    type: z.literal("object"),
    properties: z.record(z.string(), z.unknown()),
    required: z.array(z.string()).max(8),
    additionalProperties: z.literal(false),
  })
  .strict();

export const REV4_WRITE_TOOLS = [
  {
    publicName: "create_task",
    executorKey: "tasks.create",
    schemaVersion: "1",
    effect: "write",
    argumentsSchema: {
      type: "object",
      properties: {
        title: { type: "string", minLength: 1, maxLength: 200 },
        description: { type: ["string", "null"], maxLength: 5000 },
        priority: { type: "string", enum: ["low", "medium", "high"] },
        due_date: { type: ["string", "null"], format: "date" },
        due_at: { type: ["string", "null"], format: "date-time" },
        idempotency_key: { type: "string", format: "uuid" },
      },
      required: ["title"],
      additionalProperties: false,
    },
  },
  {
    publicName: "update_task",
    executorKey: "tasks.update",
    schemaVersion: "1",
    effect: "write",
    argumentsSchema: {
      type: "object",
      properties: {
        id: { type: "string", format: "uuid" },
        expected_version: { type: "integer", minimum: 1 },
        patch: {
          type: "object",
          properties: {
            title: { type: "string", minLength: 1, maxLength: 200 },
            description: { type: ["string", "null"], maxLength: 5000 },
            status: { type: "string", enum: ["todo", "doing", "done"] },
            priority: { type: "string", enum: ["low", "medium", "high"] },
            due_date: { type: ["string", "null"], format: "date" },
            due_at: { type: ["string", "null"], format: "date-time" },
          },
          additionalProperties: false,
        },
      },
      required: ["id", "expected_version", "patch"],
      additionalProperties: false,
    },
  },
  {
    publicName: "complete_task",
    executorKey: "tasks.complete",
    schemaVersion: "1",
    effect: "write",
    argumentsSchema: {
      type: "object",
      properties: {
        id: { type: "string", format: "uuid" },
        expected_version: { type: "integer", minimum: 1 },
      },
      required: ["id", "expected_version"],
      additionalProperties: false,
    },
  },
  {
    publicName: "create_event",
    executorKey: "events.create",
    schemaVersion: "1",
    effect: "write",
    argumentsSchema: {
      type: "object",
      properties: {
        title: { type: "string", minLength: 1, maxLength: 200 },
        description: { type: ["string", "null"], maxLength: 5000 },
        start_at: { type: "string", format: "date-time" },
        end_at: { type: ["string", "null"], format: "date-time" },
        location: { type: ["string", "null"], maxLength: 240 },
      },
      required: ["title", "start_at"],
      additionalProperties: false,
    },
  },
  {
    publicName: "update_event",
    executorKey: "events.update",
    schemaVersion: "1",
    effect: "write",
    argumentsSchema: {
      type: "object",
      properties: {
        id: { type: "string", format: "uuid" },
        expected_version: { type: "integer", minimum: 1 },
        patch: {
          type: "object",
          properties: {
            title: { type: "string", minLength: 1, maxLength: 200 },
            description: { type: ["string", "null"], maxLength: 5000 },
            start_at: { type: "string", format: "date-time" },
            end_at: { type: ["string", "null"], format: "date-time" },
            location: { type: ["string", "null"], maxLength: 240 },
          },
          additionalProperties: false,
        },
      },
      required: ["id", "expected_version", "patch"],
      additionalProperties: false,
    },
  },
  {
    publicName: "create_note",
    executorKey: "notes.create",
    schemaVersion: "1",
    effect: "write",
    argumentsSchema: {
      type: "object",
      properties: {
        title: { type: ["string", "null"], maxLength: 200 },
        content: { type: "string", minLength: 1, maxLength: 20000 },
      },
      required: ["content"],
      additionalProperties: false,
    },
  },
  {
    publicName: "update_note",
    executorKey: "notes.update",
    schemaVersion: "1",
    effect: "write",
    argumentsSchema: {
      type: "object",
      properties: {
        id: { type: "string", format: "uuid" },
        expected_version: { type: "integer", minimum: 1 },
        patch: {
          type: "object",
          properties: {
            title: { type: ["string", "null"], maxLength: 200 },
            content: { type: "string", minLength: 1, maxLength: 20000 },
          },
          additionalProperties: false,
        },
      },
      required: ["id", "expected_version", "patch"],
      additionalProperties: false,
    },
  },
] as const;

export const Rev4WriteToolDefinitionSchema = z.discriminatedUnion(
  "publicName",
  [
    z
      .object({
        publicName: z.literal("create_task"),
        executorKey: z.literal("tasks.create"),
        schemaVersion: z.literal("1"),
        effect: z.literal("write"),
        argumentsSchema: WriteArgumentsSchemaObject,
      })
      .strict(),
    z
      .object({
        publicName: z.literal("update_task"),
        executorKey: z.literal("tasks.update"),
        schemaVersion: z.literal("1"),
        effect: z.literal("write"),
        argumentsSchema: WriteArgumentsSchemaObject,
      })
      .strict(),
    z
      .object({
        publicName: z.literal("complete_task"),
        executorKey: z.literal("tasks.complete"),
        schemaVersion: z.literal("1"),
        effect: z.literal("write"),
        argumentsSchema: WriteArgumentsSchemaObject,
      })
      .strict(),
    z
      .object({
        publicName: z.literal("create_event"),
        executorKey: z.literal("events.create"),
        schemaVersion: z.literal("1"),
        effect: z.literal("write"),
        argumentsSchema: WriteArgumentsSchemaObject,
      })
      .strict(),
    z
      .object({
        publicName: z.literal("update_event"),
        executorKey: z.literal("events.update"),
        schemaVersion: z.literal("1"),
        effect: z.literal("write"),
        argumentsSchema: WriteArgumentsSchemaObject,
      })
      .strict(),
    z
      .object({
        publicName: z.literal("create_note"),
        executorKey: z.literal("notes.create"),
        schemaVersion: z.literal("1"),
        effect: z.literal("write"),
        argumentsSchema: WriteArgumentsSchemaObject,
      })
      .strict(),
    z
      .object({
        publicName: z.literal("update_note"),
        executorKey: z.literal("notes.update"),
        schemaVersion: z.literal("1"),
        effect: z.literal("write"),
        argumentsSchema: WriteArgumentsSchemaObject,
      })
      .strict(),
  ],
);

export const Rev4WriteConfirmationStatusSchema = z.enum([
  "pending",
  "confirmed",
  "cancelled",
  "expired",
  "conflict",
  "failed",
]);
export type Rev4WriteConfirmationStatus = z.infer<
  typeof Rev4WriteConfirmationStatusSchema
>;

export const Rev4WriteConfirmationSummarySchema = z
  .object({
    confirmationId: Uuid,
    runId: Uuid,
    conversationId: Uuid,
    stepId: Uuid,
    toolName: Rev4WriteExecutorKeySchema,
    status: Rev4WriteConfirmationStatusSchema,
    summary: z.string().min(1).max(500),
    arguments: z.record(z.string(), z.unknown()),
    actionHash: z.string().regex(/^[0-9a-f]{64}$/u),
    expiresAt: UtcTimestamp,
    createdAt: UtcTimestamp,
    updatedAt: UtcTimestamp,
    decidedAt: UtcTimestamp.nullable(),
    resultEntityId: z.string().max(128).nullable(),
    errorCode: z.string().max(64).nullable(),
  })
  .strict();
export type Rev4WriteConfirmationSummary = z.infer<
  typeof Rev4WriteConfirmationSummarySchema
>;

export const Rev4WriteConfirmationListSchema = z
  .array(Rev4WriteConfirmationSummarySchema)
  .max(50);

export const Rev4WriteConfirmRequestSchema = z
  .object({
    actionHash: z.string().regex(/^[0-9a-f]{64}$/u),
  })
  .strict();
export type Rev4WriteConfirmRequest = z.infer<
  typeof Rev4WriteConfirmRequestSchema
>;

export const Rev4WriteCancelRequestSchema = z.object({}).strict();

export const Rev4WriteConfirmationDecisionResponseSchema = z
  .object({
    confirmation: Rev4WriteConfirmationSummarySchema,
    replayed: z.boolean(),
    result: z
      .object({
        tool: Rev4WriteExecutorKeySchema,
        action: z.enum(["created", "updated", "completed"]),
        entityId: z.string().min(1).max(128),
        entity: z.record(z.string(), z.unknown()).nullable(),
      })
      .strict()
      .nullable(),
  })
  .strict();
export type Rev4WriteConfirmationDecisionResponse = z.infer<
  typeof Rev4WriteConfirmationDecisionResponseSchema
>;
