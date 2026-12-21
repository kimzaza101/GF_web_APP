import { z } from "zod";

export const LOCAL_FILE_MAX_BYTES = 4 * 1024 * 1024;
export const LOCAL_FILE_UPLOAD_CHUNK_BYTES = 32 * 1024;
export const LOCAL_FILE_DOWNLOAD_CHUNK_BYTES = 512 * 1024;

const LocalFileNameSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[^\\/\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+$/u)
  .refine((value) => value !== "." && value !== "..");

export const LocalFileSchema = z
  .object({
    id: z.string().uuid(),
    file_name: LocalFileNameSchema,
    size_bytes: z.number().int().min(0).max(LOCAL_FILE_MAX_BYTES),
    created_at: z.string().datetime({ offset: true }),
    index_status: z.enum([
      "not_indexed",
      "pending",
      "indexed",
      "unsupported_type",
      "invalid_text",
      "empty",
      "too_large",
      "owner_quota_reached",
      "extractor_unavailable",
      "failed",
    ]),
  })
  .strict();

export const LocalFileListSchema = z.array(LocalFileSchema).max(100);

export const LocalFileDownloadManifestSchema = z
  .object({
    version: z.literal(1),
    file_id: z.string().uuid(),
    file_name: LocalFileNameSchema,
    total_bytes: z.number().int().min(0).max(LOCAL_FILE_MAX_BYTES),
    chunk_bytes: z.literal(LOCAL_FILE_DOWNLOAD_CHUNK_BYTES),
    chunk_count: z.number().int().min(0).max(8),
    sha256: z.string().regex(/^[a-f0-9]{64}$/u),
  })
  .strict()
  .refine(
    (value) =>
      value.chunk_count === Math.ceil(value.total_bytes / value.chunk_bytes),
  );

export const LocalFileDownloadChunkSchema = z
  .object({
    version: z.literal(1),
    file_id: z.string().uuid(),
    chunk_index: z.number().int().min(0).max(7),
    offset_bytes: z
      .number()
      .int()
      .min(0)
      .max(LOCAL_FILE_MAX_BYTES - 1),
    total_bytes: z.number().int().min(1).max(LOCAL_FILE_MAX_BYTES),
    content_base64: z
      .string()
      .min(4)
      .max(699_052)
      .regex(/^[A-Za-z0-9+/]*={0,2}$/u),
    sha256: z.string().regex(/^[a-f0-9]{64}$/u),
  })
  .strict();

export const LocalFileUploadInitRequestSchema = z
  .object({
    file_name: z.string().trim().min(1).max(512),
    size_bytes: z.number().int().min(0).max(LOCAL_FILE_MAX_BYTES),
  })
  .strict();

export const LocalFileUploadInitResponseSchema = z
  .object({
    upload_id: z.string().uuid(),
    file_name: LocalFileNameSchema,
    total_bytes: z.number().int().min(0).max(LOCAL_FILE_MAX_BYTES),
    chunk_bytes: z.literal(LOCAL_FILE_UPLOAD_CHUNK_BYTES),
    chunk_count: z.number().int().min(0).max(128),
    expires_at: z.string().datetime({ offset: true }),
  })
  .strict();

export const LocalFileUploadChunkRequestSchema = z
  .object({
    content_base64: z
      .string()
      .min(4)
      .max(43_692)
      .regex(
        /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u,
      ),
    sha256: z.string().regex(/^[a-f0-9]{64}$/u),
  })
  .strict();

export const LocalFileUploadChunkResponseSchema = z
  .object({
    success: z.literal(true),
    upload_id: z.string().uuid(),
    chunk_index: z.number().int().min(0).max(127),
    received: z.literal(true),
  })
  .strict();

export const LocalFileUploadCancelSchema = z
  .object({
    success: z.literal(true),
    upload_id: z.string().uuid(),
    action: z.literal("cancelled"),
  })
  .strict();
export const LocalFileOperationSchema = z
  .object({
    success: z.literal(true),
    id: z.string().uuid(),
    action: z.literal("deleted"),
  })
  .strict();

export type LocalFile = z.infer<typeof LocalFileSchema>;
export type LocalFileUploadInitRequest = z.infer<
  typeof LocalFileUploadInitRequestSchema
>;
export type LocalFileUploadInitResponse = z.infer<
  typeof LocalFileUploadInitResponseSchema
>;
export type LocalFileUploadChunkRequest = z.infer<
  typeof LocalFileUploadChunkRequestSchema
>;
export type LocalFileOperation = z.infer<typeof LocalFileOperationSchema>;
