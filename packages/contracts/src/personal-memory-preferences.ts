import { z } from "zod";

export const PersonalMemoryPreferencesSchema = z
  .object({
    search_enabled: z.boolean(),
    automatic_capture_enabled: z.boolean(),
    search_available: z.boolean(),
    automatic_capture_available: z.boolean(),
    updated_at: z.iso.datetime().nullable(),
  })
  .strict();
export type PersonalMemoryPreferences = z.infer<
  typeof PersonalMemoryPreferencesSchema
>;

export const PersonalMemoryPreferencesUpdateSchema = z
  .object({
    search_enabled: z.boolean().optional(),
    automatic_capture_enabled: z.boolean().optional(),
  })
  .strict()
  .refine(
    (preferences) =>
      preferences.search_enabled !== undefined ||
      preferences.automatic_capture_enabled !== undefined,
    { message: "At least one Memory preference must be supplied." },
  );
export type PersonalMemoryPreferencesUpdate = z.infer<
  typeof PersonalMemoryPreferencesUpdateSchema
>;
