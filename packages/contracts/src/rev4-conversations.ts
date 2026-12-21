import { z } from "zod";
import { Rev4CoreEventSchema } from "./rev4-events.js";

export const REV4_RELAY_EVENT_BATCH_MAX_ITEMS = 8;

export const Rev4ConversationSummarySchema = z
  .object({
    id: z.uuid(),
    title: z.string().max(240),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .strict();
export type Rev4ConversationSummary = z.infer<
  typeof Rev4ConversationSummarySchema
>;
export const Rev4ConversationListSchema = z
  .array(Rev4ConversationSummarySchema)
  .max(100);

export const Rev4ConversationDeleteResponseSchema = z
  .object({
    success: z.literal(true),
    id: z.uuid(),
    deletedMemories: z.number().int().nonnegative(),
  })
  .strict();
export type Rev4ConversationDeleteResponse = z.infer<
  typeof Rev4ConversationDeleteResponseSchema
>;

export const Rev4RecoveryTombstoneSchema = z
  .object({
    tombstoneId: z.uuid(),
    conversationId: z.uuid(),
    createdAt: z.iso.datetime(),
    appliedAt: z.iso.datetime().nullable(),
  })
  .strict();
export type Rev4RecoveryTombstone = z.infer<typeof Rev4RecoveryTombstoneSchema>;
export const Rev4RecoveryTombstonePageSchema = z
  .array(Rev4RecoveryTombstoneSchema)
  .max(500);
export const Rev4RecoveryTombstoneReleaseRequestSchema = z
  .object({ allOlderBackupsRetired: z.literal(true) })
  .strict();
export const Rev4RecoveryTombstoneReleaseResponseSchema = z
  .object({ success: z.literal(true), conversationId: z.uuid() })
  .strict();

export const Rev4ConversationMessageSchema = z
  .object({
    id: z.uuid(),
    conversationId: z.uuid(),
    runId: z.uuid(),
    role: z.enum(["user", "assistant"]),
    content: z.string().max(131_072),
    createdAt: z.iso.datetime(),
  })
  .strict();
export type Rev4ConversationMessage = z.infer<
  typeof Rev4ConversationMessageSchema
>;
export const Rev4ConversationMessageListSchema = z
  .array(Rev4ConversationMessageSchema)
  .max(200);

export const Rev4ConversationActiveRunSchema = z
  .object({
    runId: z.uuid(),
    state: z.enum(["accepted", "running"]),
    lastEventSequence: z.number().int().nonnegative(),
  })
  .strict();
export type Rev4ConversationActiveRun = z.infer<
  typeof Rev4ConversationActiveRunSchema
>;
export const Rev4ConversationActiveRunResponseSchema = z
  .object({ activeRun: Rev4ConversationActiveRunSchema.nullable() })
  .strict();

export const Rev4RunSubmitResponseSchema = z
  .object({
    runId: z.uuid(),
    messageId: z.uuid(),
    state: z.enum(["accepted", "running", "completed", "failed", "cancelled"]),
    replayed: z.boolean(),
  })
  .strict();
export type Rev4RunSubmitResponse = z.infer<typeof Rev4RunSubmitResponseSchema>;

export const Rev4RunStatusSchema = z
  .object({
    id: z.uuid(),
    conversationId: z.uuid(),
    state: z.enum(["accepted", "running", "completed", "failed", "cancelled"]),
    deadlineAt: z.iso.datetime(),
    errorCode: z.string().max(128).nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    terminalAt: z.iso.datetime().nullable(),
  })
  .strict();
export type Rev4RunStatus = z.infer<typeof Rev4RunStatusSchema>;

export const Rev4RunCancelResponseSchema = z
  .object({ cancelled: z.boolean() })
  .strict();
export type Rev4RunCancelResponse = z.infer<typeof Rev4RunCancelResponseSchema>;

const Rev4RunEventBatchItemSchema = z
  .object({
    sequence: z.number().int().positive(),
    event: Rev4CoreEventSchema,
  })
  .strict()
  .refine((item) => item.sequence === item.event.seq, {
    message: "Event batch sequence must match the event sequence.",
  });

export const Rev4RunEventBatchSchema = z
  .object({
    runId: z.uuid(),
    afterSequence: z.number().int().nonnegative(),
    nextSequence: z.number().int().nonnegative(),
    hasMore: z.boolean(),
    runTerminal: z.boolean(),
    items: z
      .array(Rev4RunEventBatchItemSchema)
      .max(REV4_RELAY_EVENT_BATCH_MAX_ITEMS),
  })
  .strict()
  .superRefine((batch, context) => {
    let previous = batch.afterSequence;
    for (const [index, item] of batch.items.entries()) {
      if (item.event.runId !== batch.runId) {
        context.addIssue({
          code: "custom",
          message: "Event batch item must belong to the batch run.",
          path: ["items", index, "event", "runId"],
        });
      }
      if (item.sequence <= previous) {
        context.addIssue({
          code: "custom",
          message:
            "Event batch items must be strictly ordered after the cursor.",
          path: ["items", index, "sequence"],
        });
      }
      previous = item.sequence;
    }
    if (batch.nextSequence !== previous) {
      context.addIssue({
        code: "custom",
        message: "Event batch cursor must match its last item.",
        path: ["nextSequence"],
      });
    }
    if (batch.hasMore && batch.items.length === 0) {
      context.addIssue({
        code: "custom",
        message: "A batch with more events must advance the cursor.",
        path: ["hasMore"],
      });
    }
  });
export type Rev4RunEventBatch = z.infer<typeof Rev4RunEventBatchSchema>;
