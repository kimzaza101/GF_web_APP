import { z } from "zod";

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

const ToolProposal = z
  .object({
    runId: Uuid,
    epoch: z.number().int().min(1),
    stepId: Uuid,
    executorKey: z.literal("agenda.today.read"),
    schemaVersion: z.literal("1"),
    arguments: z.object({}).strict(),
  })
  .strict();

const MemoryCandidate = z
  .object({
    candidateId: Uuid,
    value: z.string().min(1).max(4000),
    kind: z.string().min(1).max(64),
    sourceMessageIds: z.array(Uuid).min(1).max(20),
    validFrom: UtcTimestamp,
    validUntil: UtcTimestamp.optional(),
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
    chunkIndex: z.number().int().min(0).max(1023),
    mime: z
      .string()
      .regex(/^audio\/[a-zA-Z0-9.+-]+$/)
      .max(100),
    sampleRate: z.number().int().min(8000).max(192000),
    durationMs: z.number().int().min(1).max(600000),
  })
  .strict();

const EventEnvelope = {
  contractVersion: z.literal("r4-ipc/0.1"),
  runId: Uuid,
  epoch: z.number().int().min(1),
  seq: z.number().int().min(1),
};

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
          chunkIndex: z.number().int().min(0).max(1023).optional(),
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
