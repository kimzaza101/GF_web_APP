import { z } from "zod";
import { Rev4ToolProposalSchema } from "./rev4-system-port.js";

const Uuid = z.uuid();
const UtcTimestamp = z.iso.datetime();

const EmotionName = z.enum([
  "neutral",
  "happy",
  "excited",
  "thinking",
  "worried",
  "annoyed",
  "shy",
  "sad",
  "sleepy",
  "surprised",
]);

const CharacterAppState = z.enum([
  "idle",
  "listening",
  "thinking",
  "speaking",
  "success",
  "error",
  "offline",
]);

const LogicalParameterTarget = z
  .object({
    headX: z.number().optional(),
    headY: z.number().optional(),
    headZ: z.number().optional(),
    eyeX: z.number().optional(),
    eyeY: z.number().optional(),
    eyeOpen: z.number().optional(),
    mouthForm: z.number().optional(),
    browY: z.number().optional(),
    browAngle: z.number().optional(),
    bodyX: z.number().optional(),
    bodyY: z.number().optional(),
    blush: z.number().optional(),
    tears: z.number().optional(),
    sweat: z.number().optional(),
    energy: z.number().optional(),
  })
  .strict();

const BehaviorIntent = z
  .object({
    state: CharacterAppState,
    primaryEmotion: EmotionName,
    emotionWeights: z
      .object({
        neutral: z.number(),
        happy: z.number(),
        excited: z.number(),
        thinking: z.number(),
        worried: z.number(),
        annoyed: z.number(),
        shy: z.number(),
        sad: z.number(),
        sleepy: z.number(),
        surprised: z.number(),
      })
      .strict(),
    intensity: z.number(),
    gesture: z.string().max(64).optional(),
    motion: z.string().max(64).optional(),
    speaking: z.boolean(),
    target: LogicalParameterTarget,
    transitionMs: z.number().int().min(0).max(60_000),
    holdMs: z.number().int().min(0).max(600_000).optional(),
    priority: z.number(),
    metadata: z
      .object({
        variationId: z.string().max(64).optional(),
        source: z.enum(["ai", "app", "fallback"]).optional(),
        reason: z.string().max(256).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

const ToolProposal = Rev4ToolProposalSchema;

const MemoryCandidate = z
  .object({
    candidateId: Uuid,
    kind: z.string().min(1).max(64),
    sourceMessageIds: z.array(Uuid).min(1).max(20),
    validFrom: UtcTimestamp,
    validUntil: UtcTimestamp.optional(),
    // "failed" = an explicit save request whose write did not happen.
    action: z.enum(["stored", "updated", "ignored", "failed"]),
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
      "unavailable",
    ]),
    memoryId: Uuid.nullable(),
    // The stored text, echoed from the System write receipt for the chat chip.
    value: z.string().min(1).max(2048).optional(),
  })
  .strict()
  .refine(
    (candidate) =>
      new Set(candidate.sourceMessageIds).size ===
      candidate.sourceMessageIds.length,
    { message: "sourceMessageIds must be unique." },
  );

const AudioChunk = z
  .object({
    audioObjectId: Uuid,
    utteranceId: Uuid,
    chunkId: Uuid,
    chunkIndex: z.number().int().min(0).max(19),
    mime: z.literal("audio/wav"),
    sampleRate: z.literal(24000),
    durationMs: z.number().int().min(1).max(60_000),
  })
  .strict();

const EventEnvelope = {
  contractVersion: z.literal("r4-ipc/0.2"),
  runId: Uuid,
  epoch: z.number().int().min(1),
  seq: z.number().int().min(1),
  // Default preserves legacy stored events; all current producers set it.
  timestamp: UtcTimestamp.default(() => new Date().toISOString()),
};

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

export const Rev4CoreEventSchema = z.discriminatedUnion("type", [
  z
    .object({
      ...EventEnvelope,
      type: z.literal("run.state"),
      data: z
        .object({
          state: z.enum([
            "accepted",
            "running",
            "completed",
            "failed",
            "cancelled",
          ]),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      ...EventEnvelope,
      type: z.literal("response.completed"),
      data: z.object({ messageId: Uuid }).strict(),
    })
    .strict(),
  z
    .object({
      ...EventEnvelope,
      type: z.literal("text.delta"),
      data: z.object({ text: z.string().min(1).max(8192) }).strict(),
    })
    .strict(),
  z
    .object({
      ...EventEnvelope,
      type: z.literal("text.final"),
      data: z.object({ text: z.string().max(131072) }).strict(),
    })
    .strict(),
  z
    .object({
      ...EventEnvelope,
      type: z.literal("tool.proposal"),
      data: ToolProposal,
    })
    .strict(),
  z
    .object({
      ...EventEnvelope,
      type: z.literal("behavior.intent"),
      data: z
        .object({
          intent: BehaviorIntent,
          utteranceId: Uuid.optional(),
          chunkId: Uuid.optional(),
          chunkIndex: z.number().int().min(0).optional(),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      ...EventEnvelope,
      type: z.literal("audio.chunk"),
      data: AudioChunk,
    })
    .strict(),
  z
    .object({
      ...EventEnvelope,
      type: z.literal("memory.candidate"),
      data: MemoryCandidate,
    })
    .strict(),
  z
    .object({
      ...EventEnvelope,
      type: z.literal("run.error"),
      data: z.object({ code: ErrorCode, retryable: z.boolean() }).strict(),
    })
    .strict(),
]);

export type Rev4CoreEvent = z.infer<typeof Rev4CoreEventSchema>;
