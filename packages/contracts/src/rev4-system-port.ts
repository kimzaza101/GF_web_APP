import { z } from "zod";
import {
  CalendarQuerySchema,
  CalendarRangeDataSchema,
} from "./calendar-query.js";
import {
  PersonalMemoryAutoCandidateSchema,
  PersonalMemoryCandidateCreateSchema,
} from "./personal-memory.js";
import {
  Rev4GoogleCalendarInputSchema,
  Rev4GoogleCalendarOutputSchema,
  Rev4GoogleDriveInputSchema,
  Rev4GoogleDriveOutputSchema,
  Rev4GmailInputSchema,
  Rev4GmailOutputSchema,
  Rev4MoodleAssignmentsInputSchema,
  Rev4MoodleAssignmentsOutputSchema,
} from "./rev4-connectors.js";
import {
  Rev4EventCreateInputSchema,
  Rev4EventUpdateInputSchema,
  Rev4NoteCreateInputSchema,
  Rev4NoteUpdateInputSchema,
  Rev4TaskCompleteInputSchema,
  Rev4TaskCreateInputSchema,
  Rev4TaskUpdateInputSchema,
  Rev4WriteConfirmationSummarySchema,
} from "./rev4-write-tools.js";

const Uuid = z.uuid();
const UtcTimestamp = z.iso.datetime();
const LocalTimestamp = z.iso
  .datetime({ offset: true })
  .refine((value) => /[+-]\d{2}:\d{2}$/.test(value));
const ErrorCode = z.enum([
  "UNAUTHORIZED",
  "DEVICE_REVOKED",
  "RUN_EXPIRED",
  "RUN_CANCELLED",
  "RUN_INTERRUPTED",
  "CONTRACT_MISMATCH",
  "TOOL_NOT_ALLOWED",
  "INVALID_ARGUMENTS",
  "VERSION_CONFLICT",
  "CONFIRMATION_REQUIRED",
  "MODEL_UNAVAILABLE",
  "CONTEXT_LIMIT",
  "AUDIO_UNAVAILABLE",
  "MEMORY_UNAVAILABLE",
  "DOCUMENTS_UNAVAILABLE",
  "CONNECTOR_UNAVAILABLE",
  "CONNECTOR_FAILED",
  "TOOL_BUDGET_EXCEEDED",
]);
const MemoryEmbeddingVector = z.union([
  z.array(z.number().finite()).length(512),
  z.array(z.number().finite()).length(768),
]);

const ToolKey = z.enum([
  "calendar.range.read",
  "agenda.today.read",
  "tasks.today.read",
  "events.today.read",
  "tasks.create",
  "tasks.update",
  "tasks.complete",
  "events.create",
  "events.update",
  "notes.create",
  "notes.update",
  "plugin.google-calendar.read",
  "plugin.gmail.read",
  "plugin.google-drive.read",
  "plugin.moodle.read",
  "memory.search",
  "memory.stage",
  "memory.auto-store",
  "documents.search",
  "audio.publish",
]);
const ServiceScope = z.enum([
  "calendar.range.read",
  "agenda.today.read",
  "tasks.today.read",
  "events.today.read",
  "tasks.create",
  "tasks.update",
  "tasks.complete",
  "events.create",
  "events.update",
  "notes.create",
  "notes.update",
  "plugin.google-calendar.read",
  "plugin.gmail.read",
  "plugin.google-drive.read",
  "plugin.moodle.read",
  "memory.search",
  "memory.stage",
  "memory.auto-store",
  "documents.search",
  "audio.publish",
]);

const AgendaTaskSchema = z
  .object({
    title: z.string().min(1).max(200),
    status: z.enum(["todo", "doing"]),
    priority: z.enum(["low", "medium", "high"]),
    due_date: z.iso.date().nullable(),
    due_at_local: LocalTimestamp.nullable(),
  })
  .strict()
  .refine((task) => (task.due_date === null) !== (task.due_at_local === null), {
    message: "Exactly one of due_date and due_at_local must be populated.",
  });

const AgendaEventSchema = z
  .object({
    title: z.string().min(1).max(200),
    start_at_local: LocalTimestamp,
    end_at_local: LocalTimestamp.nullable(),
  })
  .strict();

export const Rev4AgendaTodayDataSchema = z
  .object({
    agenda_date: z.iso.date(),
    timezone: z.string().min(1).max(64),
    tasks: z.array(AgendaTaskSchema).max(100),
    events: z.array(AgendaEventSchema).max(100),
    truncated: z.object({ tasks: z.boolean(), events: z.boolean() }).strict(),
  })
  .strict();

export const Rev4TasksTodayDataSchema = z
  .object({
    agenda_date: z.iso.date(),
    timezone: z.string().min(1).max(64),
    tasks: z.array(AgendaTaskSchema).max(100),
    truncated: z.boolean(),
  })
  .strict();

export const Rev4EventsTodayDataSchema = z
  .object({
    agenda_date: z.iso.date(),
    timezone: z.string().min(1).max(64),
    events: z.array(AgendaEventSchema).max(100),
    truncated: z.boolean(),
  })
  .strict();

const ToolProposalIdentity = {
  runId: Uuid,
  epoch: z.number().int().min(1),
  stepId: Uuid,
  schemaVersion: z.literal("1"),
};

export const Rev4ToolProposalSchema = z.discriminatedUnion("executorKey", [
  z
    .object({
      ...ToolProposalIdentity,
      executorKey: z.literal("calendar.range.read"),
      arguments: CalendarQuerySchema,
    })
    .strict(),
  z
    .object({
      ...ToolProposalIdentity,
      executorKey: z.literal("agenda.today.read"),
      arguments: z.object({}).strict(),
    })
    .strict(),
  z
    .object({
      ...ToolProposalIdentity,
      executorKey: z.literal("tasks.today.read"),
      arguments: z.object({}).strict(),
    })
    .strict(),
  z
    .object({
      ...ToolProposalIdentity,
      executorKey: z.literal("events.today.read"),
      arguments: z.object({}).strict(),
    })
    .strict(),
  z
    .object({
      ...ToolProposalIdentity,
      executorKey: z.literal("tasks.create"),
      arguments: Rev4TaskCreateInputSchema,
    })
    .strict(),
  z
    .object({
      ...ToolProposalIdentity,
      executorKey: z.literal("tasks.update"),
      arguments: Rev4TaskUpdateInputSchema,
    })
    .strict(),
  z
    .object({
      ...ToolProposalIdentity,
      executorKey: z.literal("tasks.complete"),
      arguments: Rev4TaskCompleteInputSchema,
    })
    .strict(),
  z
    .object({
      ...ToolProposalIdentity,
      executorKey: z.literal("events.create"),
      arguments: Rev4EventCreateInputSchema,
    })
    .strict(),
  z
    .object({
      ...ToolProposalIdentity,
      executorKey: z.literal("events.update"),
      arguments: Rev4EventUpdateInputSchema,
    })
    .strict(),
  z
    .object({
      ...ToolProposalIdentity,
      executorKey: z.literal("notes.create"),
      arguments: Rev4NoteCreateInputSchema,
    })
    .strict(),
  z
    .object({
      ...ToolProposalIdentity,
      executorKey: z.literal("notes.update"),
      arguments: Rev4NoteUpdateInputSchema,
    })
    .strict(),
  z
    .object({
      ...ToolProposalIdentity,
      executorKey: z.literal("plugin.google-calendar.read"),
      arguments: Rev4GoogleCalendarInputSchema,
    })
    .strict(),
  z
    .object({
      ...ToolProposalIdentity,
      executorKey: z.literal("plugin.gmail.read"),
      arguments: Rev4GmailInputSchema,
    })
    .strict(),
  z
    .object({
      ...ToolProposalIdentity,
      executorKey: z.literal("plugin.google-drive.read"),
      arguments: Rev4GoogleDriveInputSchema,
    })
    .strict(),
  z
    .object({
      ...ToolProposalIdentity,
      executorKey: z.literal("plugin.moodle.read"),
      arguments: Rev4MoodleAssignmentsInputSchema,
    })
    .strict(),
]);

export const Rev4RunGrantSchema = z
  .object({
    contractVersion: z.literal("r4-ipc/0.2"),
    issuer: z.literal("rev4-system"),
    audience: z.literal("rev4-ai-core"),
    runId: Uuid,
    requestId: Uuid,
    ownerId: Uuid,
    deviceId: Uuid,
    epoch: z.number().int().min(1),
    tools: z
      .array(ToolKey)
      .max(8)
      .refine((tools) => new Set(tools).size === tools.length, {
        message: "tools must not contain duplicates.",
      }),
    serviceScopes: z
      .array(ServiceScope)
      .max(8)
      .refine((scopes) => new Set(scopes).size === scopes.length, {
        message: "serviceScopes must not contain duplicates.",
      }),
    toolBudget: z.number().int().min(1).max(8),
    issuedAt: UtcTimestamp,
    expiresAt: UtcTimestamp,
    jti: Uuid,
    keyId: z.string().min(1).max(128),
    signature: z.string().regex(/^ed25519:[A-Za-z0-9_-]{86}$/u),
  })
  .strict()
  .refine(
    (grant) =>
      grant.tools.every((tool) => grant.serviceScopes.includes(tool)) &&
      grant.serviceScopes.every((scope) => grant.tools.includes(scope)),
    { message: "Tools and service scopes must grant the same capabilities." },
  );

export const Rev4ExecuteToolRequestSchema = z
  .object({
    proposal: Rev4ToolProposalSchema,
    grant: Rev4RunGrantSchema,
  })
  .strict();

export const Rev4VectorMemorySearchRequestSchema = z
  .object({
    stepId: Uuid,
    queryVector: MemoryEmbeddingVector,
    embeddingModelKey: z.string().trim().min(1).max(128),
    maxResults: z.number().int().min(1).max(20),
    grant: Rev4RunGrantSchema,
  })
  .strict();

export const Rev4VectorMemoryCandidateSchema = z
  .object({
    id: Uuid,
    owner_id: Uuid,
    value: z.string().min(1).max(2048),
    status: z.literal("active"),
    valid_from: UtcTimestamp,
    valid_until: UtcTimestamp.nullable(),
    expires_at: UtcTimestamp.nullable(),
    embedding_model: z.string().min(1).max(128),
    embedding: MemoryEmbeddingVector,
  })
  .strict();

export const Rev4VectorMemorySearchResponseSchema = z
  .object({
    items: z.array(Rev4VectorMemoryCandidateSchema).max(20),
  })
  .strict();

export const Rev4DocumentSearchRequestSchema = z
  .object({
    stepId: Uuid,
    query: z.string().trim().min(1).max(512),
    maxResults: z.number().int().min(1).max(5),
    grant: Rev4RunGrantSchema,
  })
  .strict();

export const Rev4DocumentSearchItemSchema = z
  .object({
    fileId: Uuid,
    fileName: z.string().min(1).max(128),
    chunkIndex: z.number().int().min(1).max(5000),
    content: z.string().min(1).max(1800),
  })
  .strict();

export const Rev4DocumentSearchResponseSchema = z
  .object({
    items: z.array(Rev4DocumentSearchItemSchema).max(5),
  })
  .strict();

export const Rev4MemoryStageRequestSchema = z
  .object({
    stepId: Uuid,
    candidate: PersonalMemoryCandidateCreateSchema,
    embeddingModelKey: z.string().trim().min(1).max(128),
    embedding: MemoryEmbeddingVector,
    grant: Rev4RunGrantSchema,
  })
  .strict();

export const Rev4MemoryStageReceiptSchema = z
  .object({
    candidateId: Uuid,
    receiptId: Uuid,
    status: z.literal("pending"),
  })
  .strict();

export const Rev4MemoryAutoStoreRequestSchema = z
  .object({
    stepId: Uuid,
    candidate: PersonalMemoryAutoCandidateSchema,
    embeddingModelKey: z.string().trim().min(1).max(128),
    embedding: MemoryEmbeddingVector,
    grant: Rev4RunGrantSchema,
  })
  .strict();

export const Rev4MemoryAutoStoreReceiptSchema = z
  .object({
    action: z.enum(["stored", "updated", "ignored"]),
    reason: z.enum([
      "accepted",
      "low_confidence",
      "unsupported_evidence",
      "sensitive_data",
      "duplicate",
      "pending_conflict",
      "temporal_conflict",
      "limit_reached",
      "disabled",
    ]),
    memoryId: Uuid.nullable(),
    receiptId: Uuid,
  })
  .strict();

export const Rev4AudioPublishRequestSchema = z
  .object({
    conversationId: Uuid,
    messageId: Uuid,
    chunkId: Uuid,
    chunkIndex: z.number().int().min(0).max(19),
    mime: z.literal("audio/wav"),
    sampleRate: z.literal(24000),
    durationMs: z.number().int().min(1).max(60_000),
    audioBase64: z.string().min(60).max(2_796_204),
    grant: Rev4RunGrantSchema,
  })
  .strict();

export const Rev4AudioPublishReceiptSchema = z
  .object({ audioObjectId: Uuid })
  .strict();

export const Rev4ToolReceiptSchema = z
  .object({
    runId: Uuid,
    stepId: Uuid,
    receiptId: Uuid,
    executorKey: z.enum([
      "calendar.range.read",
      "agenda.today.read",
      "tasks.today.read",
      "events.today.read",
      "tasks.create",
      "tasks.update",
      "tasks.complete",
      "events.create",
      "events.update",
      "notes.create",
      "notes.update",
      "plugin.google-calendar.read",
      "plugin.gmail.read",
      "plugin.google-drive.read",
      "plugin.moodle.read",
    ]),
    status: z.enum([
      "succeeded",
      "rejected",
      "failed",
      "awaiting_confirmation",
    ]),
    effect: z.enum(["read", "write"]),
    data: z
      .union([
        CalendarRangeDataSchema,
        Rev4AgendaTodayDataSchema,
        Rev4TasksTodayDataSchema,
        Rev4EventsTodayDataSchema,
        Rev4GoogleCalendarOutputSchema,
        Rev4GmailOutputSchema,
        Rev4GoogleDriveOutputSchema,
        Rev4MoodleAssignmentsOutputSchema,
      ])
      .optional(),
    confirmation: Rev4WriteConfirmationSummarySchema.optional(),
    errorCode: ErrorCode.optional(),
  })
  .strict()
  .refine(
    (receipt) =>
      receipt.status === "succeeded"
        ? receipt.data !== undefined &&
          receipt.errorCode === undefined &&
          receipt.confirmation === undefined
        : receipt.data === undefined &&
          receipt.errorCode !== undefined &&
          (receipt.status === "awaiting_confirmation" ||
            receipt.confirmation === undefined),
    {
      message:
        "Succeeded receipts require data only; other statuses require errorCode only.",
    },
  )
  .refine(
    (receipt) =>
      receipt.status !== "succeeded" ||
      (receipt.executorKey === "calendar.range.read" &&
        CalendarRangeDataSchema.safeParse(receipt.data).success) ||
      (receipt.executorKey === "agenda.today.read" &&
        Rev4AgendaTodayDataSchema.safeParse(receipt.data).success) ||
      (receipt.executorKey === "tasks.today.read" &&
        Rev4TasksTodayDataSchema.safeParse(receipt.data).success) ||
      (receipt.executorKey === "events.today.read" &&
        Rev4EventsTodayDataSchema.safeParse(receipt.data).success) ||
      (receipt.executorKey === "plugin.google-calendar.read" &&
        Rev4GoogleCalendarOutputSchema.safeParse(receipt.data).success) ||
      (receipt.executorKey === "plugin.gmail.read" &&
        Rev4GmailOutputSchema.safeParse(receipt.data).success) ||
      (receipt.executorKey === "plugin.google-drive.read" &&
        Rev4GoogleDriveOutputSchema.safeParse(receipt.data).success) ||
      (receipt.executorKey === "plugin.moodle.read" &&
        Rev4MoodleAssignmentsOutputSchema.safeParse(receipt.data).success),
    { message: "Receipt data must match its executorKey." },
  )
  .refine(
    (receipt) => {
      const isWriteKey = [
        "tasks.create",
        "tasks.update",
        "tasks.complete",
        "events.create",
        "events.update",
        "notes.create",
        "notes.update",
      ].includes(receipt.executorKey);
      return isWriteKey
        ? receipt.effect === "write"
        : receipt.effect === "read";
    },
    { message: "Receipt effect must match its executorKey." },
  );

export type Rev4ToolProposal = z.infer<typeof Rev4ToolProposalSchema>;
export type Rev4RunGrant = z.infer<typeof Rev4RunGrantSchema>;
export type Rev4ExecuteToolRequest = z.infer<
  typeof Rev4ExecuteToolRequestSchema
>;
export type Rev4VectorMemorySearchRequest = z.infer<
  typeof Rev4VectorMemorySearchRequestSchema
>;
export type Rev4VectorMemoryCandidate = z.infer<
  typeof Rev4VectorMemoryCandidateSchema
>;
export type Rev4VectorMemorySearchResponse = z.infer<
  typeof Rev4VectorMemorySearchResponseSchema
>;
export type Rev4DocumentSearchRequest = z.infer<
  typeof Rev4DocumentSearchRequestSchema
>;
export type Rev4DocumentSearchResponse = z.infer<
  typeof Rev4DocumentSearchResponseSchema
>;
export type Rev4MemoryStageRequest = z.infer<
  typeof Rev4MemoryStageRequestSchema
>;
export type Rev4MemoryStageReceipt = z.infer<
  typeof Rev4MemoryStageReceiptSchema
>;
export type Rev4MemoryAutoStoreRequest = z.infer<
  typeof Rev4MemoryAutoStoreRequestSchema
>;
export type Rev4MemoryAutoStoreReceipt = z.infer<
  typeof Rev4MemoryAutoStoreReceiptSchema
>;
export type Rev4AudioPublishRequest = z.infer<
  typeof Rev4AudioPublishRequestSchema
>;
export type Rev4AudioPublishReceipt = z.infer<
  typeof Rev4AudioPublishReceiptSchema
>;
export type Rev4AgendaTodayData = z.infer<typeof Rev4AgendaTodayDataSchema>;
export type Rev4TasksTodayData = z.infer<typeof Rev4TasksTodayDataSchema>;
export type Rev4EventsTodayData = z.infer<typeof Rev4EventsTodayDataSchema>;
export type Rev4ToolReceipt = z.infer<typeof Rev4ToolReceiptSchema>;
