import { Injectable } from "@nestjs/common";
import { z } from "zod";
import type { Event } from "@secretary/contracts";
import type {
  PluginExecutionContext,
  PluginManifest,
  SystemPlugin,
} from "./plugin-registry.js";

const FakeCalendarInputSchema = z
  .object({
    startAt: z.iso.datetime({ offset: true }),
    endAt: z.iso.datetime({ offset: true }),
  })
  .strict()
  .refine((input) => Date.parse(input.endAt) > Date.parse(input.startAt), {
    message: "endAt must be later than startAt.",
    path: ["endAt"],
  });

const FakeCalendarOutputSchema = z
  .object({
    items: z
      .array(
        z
          .object({
            title: z.string().min(1).max(200),
            startAt: z.iso.datetime({ offset: true }),
            endAt: z.iso.datetime({ offset: true }).nullable(),
          })
          .strict(),
      )
      .max(100),
  })
  .strict();

const OWNER_A = "f47ac10b-58cc-4372-a567-0e02b2c3d479";
const OWNER_B = "c56a4180-65aa-42ec-a945-5fd21dec0538";

const FIXTURES: Array<Event & { user_id: string }> = [
  {
    id: "bc2327a9-1f6f-4afe-a08b-3e8c976b0f41",
    user_id: OWNER_A,
    title: "Owner A planning",
    description: null,
    start_at: "2026-10-10T02:00:00.000Z",
    end_at: "2026-10-10T03:00:00.000Z",
    location: null,
    version: 1,
    created_at: "2026-10-01T00:00:00.000Z",
    updated_at: "2026-10-01T00:00:00.000Z",
  },
  {
    id: "4d5a3b95-ec82-4ff2-b279-81d22d81f08e",
    user_id: OWNER_B,
    title: "Owner B private event",
    description: null,
    start_at: "2026-10-10T02:30:00.000Z",
    end_at: "2026-10-10T03:30:00.000Z",
    location: null,
    version: 1,
    created_at: "2026-10-01T00:00:00.000Z",
    updated_at: "2026-10-01T00:00:00.000Z",
  },
];

@Injectable()
export class FakeCalendarPlugin implements SystemPlugin {
  readonly manifest: PluginManifest = {
    id: "builtin.fake-calendar",
    version: "1.0.0",
    providerType: "builtin",
    capabilities: ["calendar.read"],
    effect: "read",
    timeoutMs: 250,
    maxRetries: 1,
    enabled: true,
    secretRefs: [],
    allowedExternalHosts: [],
  };
  readonly inputSchema = FakeCalendarInputSchema;
  readonly outputSchema = FakeCalendarOutputSchema;

  async execute(
    input: unknown,
    context: PluginExecutionContext,
  ): Promise<unknown> {
    if (context.signal.aborted) throw new Error("Plugin call was cancelled.");
    const range = FakeCalendarInputSchema.parse(input);
    const start = Date.parse(range.startAt);
    const end = Date.parse(range.endAt);
    const items = FIXTURES.filter(
      (event) =>
        event.user_id === context.ownerId &&
        Date.parse(event.start_at) < end &&
        (event.end_at === null || Date.parse(event.end_at) > start),
    ).map(({ title, start_at, end_at }) => ({
      title,
      startAt: start_at,
      endAt: end_at,
    }));
    return { items };
  }
}

export { OWNER_A as FAKE_CALENDAR_OWNER_A, OWNER_B as FAKE_CALENDAR_OWNER_B };
