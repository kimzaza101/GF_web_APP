import { z } from "zod";
import { Rev4ConnectorToolDefinitionSchema } from "./rev4-connectors.js";

const Uuid = z.uuid();
const UtcTimestamp = z.iso.datetime();

const AgendaArgumentsSchema = z
  .object({
    type: z.literal("object"),
    properties: z.object({}).strict(),
    required: z.array(z.never()).max(0),
    additionalProperties: z.literal(false),
  })
  .strict();

export const Rev4ToolDefinitionSchema = z.union([
  z.discriminatedUnion("publicName", [
    z
      .object({
        publicName: z.literal("get_today_agenda"),
        executorKey: z.literal("agenda.today.read"),
        schemaVersion: z.literal("1"),
        effect: z.literal("read"),
        argumentsSchema: AgendaArgumentsSchema,
      })
      .strict(),
    z
      .object({
        publicName: z.literal("get_today_tasks"),
        executorKey: z.literal("tasks.today.read"),
        schemaVersion: z.literal("1"),
        effect: z.literal("read"),
        argumentsSchema: AgendaArgumentsSchema,
      })
      .strict(),
    z
      .object({
        publicName: z.literal("get_today_events"),
        executorKey: z.literal("events.today.read"),
        schemaVersion: z.literal("1"),
        effect: z.literal("read"),
        argumentsSchema: AgendaArgumentsSchema,
      })
      .strict(),
  ]),
  Rev4ConnectorToolDefinitionSchema,
]);

const CoreInputPayloadSchema = z
  .object({
    text: z.string().max(8192),
    source: z.enum(["text", "voice"]),
    audioObjectId: Uuid.optional(),
  })
  .strict()
  .refine(
    (input) =>
      input.source === "voice"
        ? input.audioObjectId !== undefined
        : input.audioObjectId === undefined,
    {
      message:
        "Voice input requires an audio object ID; text input forbids one.",
    },
  );

const CoreHistoryMessageSchema = z
  .object({
    id: Uuid,
    role: z.enum(["user", "assistant"]),
    text: z.string().max(131072),
  })
  .strict();

export const Rev4CoreInputSchema = z
  .object({
    contractVersion: z.literal("r4-ipc/0.2"),
    runId: Uuid,
    requestId: Uuid,
    conversationId: Uuid,
    messageId: Uuid,
    epoch: z.number().int().min(1),
    principal: z.object({ ownerId: Uuid, deviceId: Uuid }).strict(),
    input: CoreInputPayloadSchema,
    referenceNow: UtcTimestamp,
    timezone: z.string().min(1).max(64),
    locale: z.string().min(2).max(35),
    deadlineAt: UtcTimestamp,
    grantId: Uuid,
    allowedTools: z.array(Rev4ToolDefinitionSchema).max(8),
    history: z.array(CoreHistoryMessageSchema).max(20),
    personaKey: z.string().min(1).max(64),
  })
  .strict();

export type Rev4CoreInput = z.infer<typeof Rev4CoreInputSchema>;
export type Rev4ToolDefinition = z.infer<typeof Rev4ToolDefinitionSchema>;
