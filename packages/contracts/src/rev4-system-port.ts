import { z } from "zod";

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
  "CONTRACT_MISMATCH",
  "TOOL_NOT_ALLOWED",
  "INVALID_ARGUMENTS",
  "VERSION_CONFLICT",
  "CONFIRMATION_REQUIRED",
  "MODEL_UNAVAILABLE",
  "CONTEXT_LIMIT",
  "AUDIO_UNAVAILABLE",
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

export const Rev4ToolProposalSchema = z
  .object({
    runId: Uuid,
    epoch: z.number().int().min(1),
    stepId: Uuid,
    executorKey: z.literal("agenda.today.read"),
    schemaVersion: z.literal("1"),
    arguments: z.object({}).strict(),
  })
  .strict();

export const Rev4RunGrantSchema = z
  .object({
    issuer: z.literal("rev4-system"),
    audience: z.literal("rev4-ai-core"),
    runId: Uuid,
    requestId: Uuid,
    ownerId: Uuid,
    deviceId: Uuid,
    epoch: z.number().int().min(1),
    tools: z
      .array(z.literal("agenda.today.read"))
      .max(1)
      .refine((tools) => new Set(tools).size === tools.length, {
        message: "tools must not contain duplicates.",
      }),
    serviceScopes: z
      .array(z.literal("agenda.today.read"))
      .refine((scopes) => new Set(scopes).size === scopes.length, {
        message: "serviceScopes must not contain duplicates.",
      }),
    issuedAt: UtcTimestamp,
    expiresAt: UtcTimestamp,
    jti: Uuid,
    keyId: z.string().min(1).max(128),
    signature: z.string().regex(/^ed25519:[A-Za-z0-9_-]{86}$/u),
  })
  .strict();

export const Rev4ExecuteToolRequestSchema = z
  .object({
    proposal: Rev4ToolProposalSchema,
    grant: Rev4RunGrantSchema,
  })
  .strict();

export const Rev4ToolReceiptSchema = z
  .object({
    runId: Uuid,
    stepId: Uuid,
    receiptId: Uuid,
    status: z.enum([
      "succeeded",
      "rejected",
      "failed",
      "awaiting_confirmation",
    ]),
    effect: z.enum(["read", "write"]),
    data: Rev4AgendaTodayDataSchema.optional(),
    errorCode: ErrorCode.optional(),
  })
  .strict()
  .refine(
    (receipt) =>
      receipt.status === "succeeded"
        ? receipt.data !== undefined && receipt.errorCode === undefined
        : receipt.data === undefined && receipt.errorCode !== undefined,
    {
      message:
        "Succeeded receipts require data only; other statuses require errorCode only.",
    },
  );

export type Rev4ToolProposal = z.infer<typeof Rev4ToolProposalSchema>;
export type Rev4RunGrant = z.infer<typeof Rev4RunGrantSchema>;
export type Rev4ExecuteToolRequest = z.infer<
  typeof Rev4ExecuteToolRequestSchema
>;
export type Rev4AgendaTodayData = z.infer<typeof Rev4AgendaTodayDataSchema>;
export type Rev4ToolReceipt = z.infer<typeof Rev4ToolReceiptSchema>;
