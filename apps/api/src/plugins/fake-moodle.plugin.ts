import { Injectable } from "@nestjs/common";
import { z } from "zod";
import type {
  PluginExecutionContext,
  PluginManifest,
  SystemPlugin,
} from "./plugin-registry.js";

const FakeMoodleInputSchema = z
  .object({
    courseId: z.uuid(),
    dueFrom: z.iso.datetime({ offset: true }),
    dueBefore: z.iso.datetime({ offset: true }),
  })
  .strict()
  .refine((input) => Date.parse(input.dueBefore) > Date.parse(input.dueFrom), {
    message: "dueBefore must be later than dueFrom.",
    path: ["dueBefore"],
  });

const FakeMoodleOutputSchema = z
  .object({
    assignments: z
      .array(
        z
          .object({
            courseId: z.uuid(),
            courseName: z.string().min(1).max(160),
            title: z.string().min(1).max(200),
            dueAt: z.iso.datetime({ offset: true }),
            submitted: z.boolean(),
          })
          .strict(),
      )
      .max(100),
  })
  .strict();

const OWNER_A = "f47ac10b-58cc-4372-a567-0e02b2c3d479";
const OWNER_B = "c56a4180-65aa-42ec-a945-5fd21dec0538";
const COURSE_A = "c03a3300-9056-4bdf-bf9b-4d9f07fd115a";
const COURSE_B = "de219687-8f07-4bc8-a0f7-5d837863442c";

interface FakeAssignment {
  ownerId: string;
  courseId: string;
  courseName: string;
  title: string;
  dueAt: string;
  submitted: boolean;
}

const FIXTURES: FakeAssignment[] = [
  {
    ownerId: OWNER_A,
    courseId: COURSE_A,
    courseName: "Systems Engineering",
    title: "Architecture reflection",
    dueAt: "2026-10-12T17:00:00.000Z",
    submitted: false,
  },
  {
    ownerId: OWNER_A,
    courseId: COURSE_A,
    courseName: "Systems Engineering",
    title: "Weekly quiz",
    dueAt: "2026-10-13T17:00:00.000Z",
    submitted: true,
  },
  {
    ownerId: OWNER_B,
    courseId: COURSE_B,
    courseName: "Private research seminar",
    title: "Reading response",
    dueAt: "2026-10-12T18:00:00.000Z",
    submitted: false,
  },
];

@Injectable()
export class FakeMoodlePlugin implements SystemPlugin {
  readonly manifest: PluginManifest = {
    id: "builtin.fake-moodle",
    version: "1.0.0",
    providerType: "builtin",
    capabilities: ["lms.assignments.read"],
    effect: "read",
    timeoutMs: 250,
    maxRetries: 1,
    enabled: true,
    secretRefs: [],
    allowedExternalHosts: [],
  };
  readonly inputSchema = FakeMoodleInputSchema;
  readonly outputSchema = FakeMoodleOutputSchema;

  async execute(
    input: unknown,
    context: PluginExecutionContext,
  ): Promise<unknown> {
    if (context.signal.aborted) throw new Error("Plugin call was cancelled.");
    const query = FakeMoodleInputSchema.parse(input);
    const start = Date.parse(query.dueFrom);
    const end = Date.parse(query.dueBefore);
    const assignments = FIXTURES.filter((assignment) => {
      const dueAt = Date.parse(assignment.dueAt);
      return (
        assignment.ownerId === context.ownerId &&
        assignment.courseId === query.courseId &&
        dueAt >= start &&
        dueAt < end
      );
    }).map(({ courseId, courseName, title, dueAt, submitted }) => ({
      courseId,
      courseName,
      title,
      dueAt,
      submitted,
    }));
    return { assignments };
  }
}

export {
  COURSE_A as FAKE_MOODLE_COURSE_A,
  COURSE_B as FAKE_MOODLE_COURSE_B,
  OWNER_A as FAKE_MOODLE_OWNER_A,
  OWNER_B as FAKE_MOODLE_OWNER_B,
};
