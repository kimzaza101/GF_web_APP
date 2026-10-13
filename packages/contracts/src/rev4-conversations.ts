import { z } from "zod";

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

export const Rev4RunSubmitResponseSchema = z
  .object({
    runId: z.uuid(),
    messageId: z.uuid(),
    state: z.enum(["accepted", "running", "completed", "failed", "cancelled"]),
    replayed: z.boolean(),
  })
  .strict();
export type Rev4RunSubmitResponse = z.infer<typeof Rev4RunSubmitResponseSchema>;

export const Rev4RunCancelResponseSchema = z
  .object({ cancelled: z.boolean() })
  .strict();
export type Rev4RunCancelResponse = z.infer<typeof Rev4RunCancelResponseSchema>;
