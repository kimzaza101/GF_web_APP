import { z } from "zod";

export const REV4_AUDIO_RELAY_CHUNK_BYTES = 512 * 1024;
export const REV4_AUDIO_OBJECT_MAX_BYTES = 8 * 1024 * 1024;

const AUDIO_SHA256 = /^[0-9a-f]{64}$/u;
const BASE64 =
  /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u;

export const Rev4AudioRelayChunkSchema = z
  .object({
    version: z.literal(1),
    audioId: z.uuid(),
    index: z.number().int().min(0).max(15),
    offset: z.number().int().min(0).max(REV4_AUDIO_OBJECT_MAX_BYTES),
    chunkCount: z.number().int().min(1).max(16),
    totalBytes: z.number().int().min(44).max(REV4_AUDIO_OBJECT_MAX_BYTES),
    chunkByteLength: z.number().int().min(1).max(REV4_AUDIO_RELAY_CHUNK_BYTES),
    audioSha256: z.string().regex(AUDIO_SHA256),
    chunkSha256: z.string().regex(AUDIO_SHA256),
    audioBase64: z
      .string()
      .min(4)
      .max(Math.ceil((REV4_AUDIO_RELAY_CHUNK_BYTES + 2) / 3) * 4)
      .regex(BASE64),
  })
  .strict()
  .refine((chunk) => chunk.index < chunk.chunkCount)
  .refine(
    (chunk) =>
      chunk.chunkCount ===
      Math.ceil(chunk.totalBytes / REV4_AUDIO_RELAY_CHUNK_BYTES),
  )
  .refine(
    (chunk) => chunk.offset === chunk.index * REV4_AUDIO_RELAY_CHUNK_BYTES,
  )
  .refine(
    (chunk) =>
      chunk.chunkByteLength ===
      Math.min(REV4_AUDIO_RELAY_CHUNK_BYTES, chunk.totalBytes - chunk.offset),
  )
  .refine(
    (chunk) =>
      chunk.audioBase64.length === Math.ceil(chunk.chunkByteLength / 3) * 4,
  );

export type Rev4AudioRelayChunk = z.infer<typeof Rev4AudioRelayChunkSchema>;
