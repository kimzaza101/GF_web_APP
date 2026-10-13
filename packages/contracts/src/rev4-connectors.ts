import { z } from "zod";

const DateTimeWithOffset = z.iso.datetime({ offset: true });

export const Rev4ConnectorExecutorKeySchema = z.enum([
  "plugin.google-calendar.read",
  "plugin.gmail.read",
  "plugin.google-drive.read",
  "plugin.moodle.read",
]);

export const Rev4GoogleCalendarInputSchema = z
  .object({
    startAt: DateTimeWithOffset,
    endAt: DateTimeWithOffset,
    limit: z.number().int().min(1).max(20).default(10),
  })
  .strict()
  .refine((input) => Date.parse(input.endAt) > Date.parse(input.startAt), {
    message: "endAt must be later than startAt.",
    path: ["endAt"],
  });

export const Rev4GoogleCalendarOutputSchema = z
  .object({
    items: z
      .array(
        z
          .object({
            title: z.string().min(1).max(200),
            startAt: DateTimeWithOffset,
            endAt: DateTimeWithOffset.nullable(),
          })
          .strict(),
      )
      .max(20),
    truncated: z.boolean(),
  })
  .strict();

export const Rev4GmailInputSchema = z
  .object({
    query: z.string().trim().min(1).max(200),
    limit: z.number().int().min(1).max(5).default(5),
  })
  .strict();

export const Rev4GmailOutputSchema = z
  .object({
    messages: z
      .array(
        z
          .object({
            id: z.string().min(1).max(128),
            threadId: z.string().min(1).max(128).nullable(),
            from: z.string().max(160).nullable(),
            subject: z.string().max(240).nullable(),
            date: z.string().max(96).nullable(),
            snippet: z.string().max(512),
          })
          .strict(),
      )
      .max(5),
    truncated: z.boolean(),
  })
  .strict();

export const Rev4GoogleDriveInputSchema = z
  .object({
    query: z.string().trim().min(1).max(500),
    limit: z.number().int().min(1).max(5).default(5),
  })
  .strict();

export const Rev4GoogleDriveOutputSchema = z
  .object({
    files: z
      .array(
        z
          .object({
            id: z.string().min(1).max(128),
            name: z.string().min(1).max(300),
            mimeType: z.string().max(128).nullable(),
            modifiedTime: DateTimeWithOffset.nullable(),
            webViewLink: z.string().url().max(512).nullable(),
          })
          .strict(),
      )
      .max(5),
    truncated: z.boolean(),
  })
  .strict();

export const Rev4MoodleAssignmentsInputSchema = z
  .object({
    courseIds: z
      .array(z.number().int().min(1).max(2_147_483_647))
      .max(50)
      .optional(),
    dueFrom: DateTimeWithOffset,
    dueBefore: DateTimeWithOffset,
    limit: z.number().int().min(1).max(10).default(10),
  })
  .strict()
  .refine((input) => Date.parse(input.dueBefore) > Date.parse(input.dueFrom), {
    message: "dueBefore must be later than dueFrom.",
    path: ["dueBefore"],
  });

export const Rev4MoodleAssignmentsOutputSchema = z
  .object({
    assignments: z
      .array(
        z
          .object({
            courseId: z.number().int().positive(),
            courseName: z.string().min(1).max(160),
            assignmentId: z.number().int().positive(),
            title: z.string().min(1).max(200),
            dueAt: DateTimeWithOffset,
          })
          .strict(),
      )
      .max(10),
    truncated: z.boolean(),
  })
  .strict();

const CalendarArgumentsSchema = z
  .object({
    type: z.literal("object"),
    properties: z
      .object({
        startAt: z
          .object({ type: z.literal("string"), format: z.literal("date-time") })
          .strict(),
        endAt: z
          .object({ type: z.literal("string"), format: z.literal("date-time") })
          .strict(),
        limit: z
          .object({
            type: z.literal("integer"),
            minimum: z.literal(1),
            maximum: z.literal(20),
          })
          .strict()
          .optional(),
      })
      .strict(),
    required: z.tuple([z.literal("startAt"), z.literal("endAt")]),
    additionalProperties: z.literal(false),
  })
  .strict();

const GmailArgumentsSchema = z
  .object({
    type: z.literal("object"),
    properties: z
      .object({
        query: z
          .object({
            type: z.literal("string"),
            minLength: z.literal(1),
            maxLength: z.literal(200),
          })
          .strict(),
        limit: z
          .object({
            type: z.literal("integer"),
            minimum: z.literal(1),
            maximum: z.literal(5),
          })
          .strict()
          .optional(),
      })
      .strict(),
    required: z.tuple([z.literal("query")]),
    additionalProperties: z.literal(false),
  })
  .strict();

const DriveArgumentsSchema = z
  .object({
    type: z.literal("object"),
    properties: z
      .object({
        query: z
          .object({
            type: z.literal("string"),
            minLength: z.literal(1),
            maxLength: z.literal(500),
          })
          .strict(),
        limit: z
          .object({
            type: z.literal("integer"),
            minimum: z.literal(1),
            maximum: z.literal(5),
          })
          .strict()
          .optional(),
      })
      .strict(),
    required: z.tuple([z.literal("query")]),
    additionalProperties: z.literal(false),
  })
  .strict();

const MoodleArgumentsSchema = z
  .object({
    type: z.literal("object"),
    properties: z
      .object({
        courseIds: z
          .object({
            type: z.literal("array"),
            items: z
              .object({
                type: z.literal("integer"),
                minimum: z.literal(1),
                maximum: z.literal(2_147_483_647),
              })
              .strict(),
            maxItems: z.literal(50),
          })
          .strict()
          .optional(),
        dueFrom: z
          .object({ type: z.literal("string"), format: z.literal("date-time") })
          .strict(),
        dueBefore: z
          .object({ type: z.literal("string"), format: z.literal("date-time") })
          .strict(),
        limit: z
          .object({
            type: z.literal("integer"),
            minimum: z.literal(1),
            maximum: z.literal(10),
          })
          .strict()
          .optional(),
      })
      .strict(),
    required: z.tuple([z.literal("dueFrom"), z.literal("dueBefore")]),
    additionalProperties: z.literal(false),
  })
  .strict();

export const Rev4ConnectorToolArgumentsSchema = z.discriminatedUnion(
  "executorKey",
  [
    z
      .object({
        executorKey: z.literal("plugin.google-calendar.read"),
        argumentsSchema: CalendarArgumentsSchema,
      })
      .strict(),
    z
      .object({
        executorKey: z.literal("plugin.gmail.read"),
        argumentsSchema: GmailArgumentsSchema,
      })
      .strict(),
    z
      .object({
        executorKey: z.literal("plugin.google-drive.read"),
        argumentsSchema: DriveArgumentsSchema,
      })
      .strict(),
    z
      .object({
        executorKey: z.literal("plugin.moodle.read"),
        argumentsSchema: MoodleArgumentsSchema,
      })
      .strict(),
  ],
);

export const REV4_READONLY_CONNECTOR_TOOLS = [
  {
    pluginId: "google-calendar.readonly",
    publicName: "get_google_calendar_events",
    executorKey: "plugin.google-calendar.read",
    schemaVersion: "1",
    effect: "read",
    argumentsSchema: CalendarArgumentsSchema.parse({
      type: "object",
      properties: {
        startAt: { type: "string", format: "date-time" },
        endAt: { type: "string", format: "date-time" },
        limit: { type: "integer", minimum: 1, maximum: 20 },
      },
      required: ["startAt", "endAt"],
      additionalProperties: false,
    }),
  },
  {
    pluginId: "gmail.readonly",
    publicName: "search_gmail_metadata",
    executorKey: "plugin.gmail.read",
    schemaVersion: "1",
    effect: "read",
    argumentsSchema: GmailArgumentsSchema.parse({
      type: "object",
      properties: {
        query: { type: "string", minLength: 1, maxLength: 200 },
        limit: { type: "integer", minimum: 1, maximum: 5 },
      },
      required: ["query"],
      additionalProperties: false,
    }),
  },
  {
    pluginId: "drive.metadata.readonly",
    publicName: "search_google_drive_metadata",
    executorKey: "plugin.google-drive.read",
    schemaVersion: "1",
    effect: "read",
    argumentsSchema: DriveArgumentsSchema.parse({
      type: "object",
      properties: {
        query: { type: "string", minLength: 1, maxLength: 500 },
        limit: { type: "integer", minimum: 1, maximum: 5 },
      },
      required: ["query"],
      additionalProperties: false,
    }),
  },
  {
    pluginId: "moodle.assignments.readonly",
    publicName: "get_moodle_assignments",
    executorKey: "plugin.moodle.read",
    schemaVersion: "1",
    effect: "read",
    argumentsSchema: MoodleArgumentsSchema.parse({
      type: "object",
      properties: {
        courseIds: {
          type: "array",
          items: { type: "integer", minimum: 1, maximum: 2_147_483_647 },
          maxItems: 50,
        },
        dueFrom: { type: "string", format: "date-time" },
        dueBefore: { type: "string", format: "date-time" },
        limit: { type: "integer", minimum: 1, maximum: 10 },
      },
      required: ["dueFrom", "dueBefore"],
      additionalProperties: false,
    }),
  },
] as const;

export const Rev4ConnectorToolDefinitionSchema = z.discriminatedUnion(
  "publicName",
  [
    z
      .object({
        publicName: z.literal("get_google_calendar_events"),
        executorKey: z.literal("plugin.google-calendar.read"),
        schemaVersion: z.literal("1"),
        effect: z.literal("read"),
        argumentsSchema: CalendarArgumentsSchema,
      })
      .strict(),
    z
      .object({
        publicName: z.literal("search_gmail_metadata"),
        executorKey: z.literal("plugin.gmail.read"),
        schemaVersion: z.literal("1"),
        effect: z.literal("read"),
        argumentsSchema: GmailArgumentsSchema,
      })
      .strict(),
    z
      .object({
        publicName: z.literal("search_google_drive_metadata"),
        executorKey: z.literal("plugin.google-drive.read"),
        schemaVersion: z.literal("1"),
        effect: z.literal("read"),
        argumentsSchema: DriveArgumentsSchema,
      })
      .strict(),
    z
      .object({
        publicName: z.literal("get_moodle_assignments"),
        executorKey: z.literal("plugin.moodle.read"),
        schemaVersion: z.literal("1"),
        effect: z.literal("read"),
        argumentsSchema: MoodleArgumentsSchema,
      })
      .strict(),
  ],
);

export const Rev4ExternalToolReceiptDataSchema = z.union([
  Rev4GoogleCalendarOutputSchema,
  Rev4GmailOutputSchema,
  Rev4GoogleDriveOutputSchema,
  Rev4MoodleAssignmentsOutputSchema,
]);

export const Rev4ExternalToolExecutorKeySchema = Rev4ConnectorExecutorKeySchema;

export type Rev4ConnectorExecutorKey = z.infer<
  typeof Rev4ConnectorExecutorKeySchema
>;
