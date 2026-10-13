import { z } from "zod";

export const DeviceSessionSchema = z
  .object({
    accessToken: z.string().min(40).max(256),
    refreshToken: z.string().min(40).max(256),
    accessExpiresAt: z.iso.datetime({ offset: true }),
    refreshExpiresAt: z.iso.datetime({ offset: true }),
    sessionId: z.uuid(),
    userId: z.uuid(),
    ownerId: z.uuid(),
    deviceId: z.uuid(),
  })
  .strict();

export type DeviceSession = z.infer<typeof DeviceSessionSchema>;

export const DevicePairingCodeSchema = z
  .object({
    code: z.string().regex(/^\d{6}$/u),
    expiresAt: z.iso.datetime({ offset: true }),
  })
  .strict();

export type DevicePairingCode = z.infer<typeof DevicePairingCodeSchema>;

export const DeviceSessionSummarySchema = z
  .object({
    sessionId: z.uuid(),
    deviceId: z.uuid(),
    createdAt: z.iso.datetime({ offset: true }),
    lastRefreshedAt: z.iso.datetime({ offset: true }).nullable(),
    accessExpiresAt: z.iso.datetime({ offset: true }),
    refreshExpiresAt: z.iso.datetime({ offset: true }),
    current: z.boolean(),
  })
  .strict();

export const DeviceSessionListSchema = z
  .array(DeviceSessionSummarySchema)
  .max(100);

export const DeviceSessionRevokeResponseSchema = z
  .object({ revoked: z.literal(true) })
  .strict();

export type DeviceSessionSummary = z.infer<typeof DeviceSessionSummarySchema>;
