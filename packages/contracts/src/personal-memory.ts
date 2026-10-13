import { z } from "zod";

export const PersonalMemoryKindSchema = z.enum([
  "preference",
  "profile_fact",
  "project",
  "habit",
  "schedule_pattern",
  "important_fact",
  "open_loop",
  "temporary_state",
]);
export type PersonalMemoryKind = z.infer<typeof PersonalMemoryKindSchema>;

export const PersonalMemoryStatusSchema = z.enum([
  "pending",
  "active",
  "superseded",
  "expired",
  "deleted",
]);

const OptionalSourceIdSchema = z.uuid().nullable();
const OptionalInstantSchema = z.iso.datetime().nullable();

export const PersonalMemorySchema = z
  .object({
    id: z.uuid(),
    owner_id: z.uuid(),
    kind: PersonalMemoryKindSchema,
    key: z.string().max(128).nullable(),
    value: z.string().min(1).max(2048),
    status: PersonalMemoryStatusSchema,
    confidence: z.number().min(0).max(1),
    source_conversation_id: OptionalSourceIdSchema,
    source_message_id: OptionalSourceIdSchema,
    source_run_id: OptionalSourceIdSchema,
    source_created_at: OptionalInstantSchema,
    created_at: z.iso.datetime(),
    updated_at: z.iso.datetime(),
    valid_from: z.iso.datetime(),
    valid_until: OptionalInstantSchema,
    expires_at: OptionalInstantSchema,
    supersedes_id: OptionalSourceIdSchema,
    version: z.number().int().positive(),
  })
  .strict();
export type PersonalMemory = z.infer<typeof PersonalMemorySchema>;

export const PersonalMemoryCandidateCreateSchema = z
  .object({
    kind: PersonalMemoryKindSchema,
    key: z.string().trim().min(1).max(128).nullable().optional(),
    value: z.string().trim().min(1).max(2048),
    source_conversation_id: z.uuid().optional(),
    source_message_id: z.uuid().optional(),
    source_run_id: z.uuid().optional(),
    source_created_at: z.iso.datetime().optional(),
    valid_from: z.iso.datetime().optional(),
    valid_until: z.iso.datetime().optional(),
    expires_at: z.iso.datetime().optional(),
  })
  .strict()
  .refine(
    (input) => {
      const sourceIds = [
        input.source_conversation_id,
        input.source_message_id,
        input.source_run_id,
      ];
      const hasAllSourceIds = sourceIds.every((field) => field !== undefined);
      const hasNoSourceIds = sourceIds.every((field) => field === undefined);
      return (
        hasAllSourceIds ||
        (hasNoSourceIds && input.source_created_at === undefined)
      );
    },
    {
      message:
        "Memory source provenance must include conversation, message, and run IDs together.",
    },
  )
  .refine(
    (input) =>
      !input.valid_until ||
      !input.valid_from ||
      Date.parse(input.valid_until) > Date.parse(input.valid_from),
    { message: "Memory valid_until must be later than valid_from." },
  )
  .refine(
    (input) =>
      !input.expires_at ||
      !input.valid_from ||
      Date.parse(input.expires_at) > Date.parse(input.valid_from),
    { message: "Memory expires_at must be later than valid_from." },
  );
export type PersonalMemoryCandidateCreate = z.infer<
  typeof PersonalMemoryCandidateCreateSchema
>;

export const PersonalMemoryAutoCandidateSchema =
  PersonalMemoryCandidateCreateSchema.safeExtend({
    kind: z.enum(["preference", "project"]),
    key: z.string().trim().min(1).max(128),
    value: z.string().trim().min(1).max(200),
    evidence: z.string().trim().min(1).max(200),
    confidence: z.number().min(0).max(1),
  }).strict();
export type PersonalMemoryAutoCandidate = z.infer<
  typeof PersonalMemoryAutoCandidateSchema
>;

const ReviewBaseSchema = z.object({
  expected_version: z.number().int().positive(),
});
export const PersonalMemoryReviewSchema = z.discriminatedUnion("action", [
  ReviewBaseSchema.extend({ action: z.literal("approve") }).strict(),
  ReviewBaseSchema.extend({ action: z.literal("reject") }).strict(),
  ReviewBaseSchema.extend({
    action: z.literal("edit"),
    kind: PersonalMemoryKindSchema,
    key: z.string().trim().min(1).max(128).nullable(),
    value: z.string().trim().min(1).max(2048),
    valid_from: z.iso.datetime(),
    valid_until: z.iso.datetime().nullable(),
    expires_at: z.iso.datetime().nullable(),
  })
    .strict()
    .refine(
      (input) =>
        input.valid_until === null ||
        Date.parse(input.valid_until) > Date.parse(input.valid_from),
      { message: "Memory valid_until must be later than valid_from." },
    ),
]);
export type PersonalMemoryReview = z.infer<typeof PersonalMemoryReviewSchema>;

export const PersonalMemoryListQuerySchema = z
  .object({
    query: z.string().trim().max(200).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(100),
  })
  .strict();

export const PersonalMemoryListSchema = z.array(PersonalMemorySchema).max(100);

export const PersonalMemoryOperationSchema = z
  .object({
    success: z.literal(true),
    id: z.uuid(),
    action: z.enum(["created", "approved", "edited", "rejected", "deleted"]),
  })
  .strict();
