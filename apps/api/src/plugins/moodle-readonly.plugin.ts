import {
  Rev4MoodleAssignmentsInputSchema as MoodleInputSchema,
  Rev4MoodleAssignmentsOutputSchema as MoodleOutputSchema,
} from "@secretary/contracts";
import type {
  PluginExecutionContext,
  PluginManifest,
  SystemPlugin,
} from "./plugin-registry.js";
import { readBoundedJson } from "./bounded-json.js";

type Environment = NodeJS.ProcessEnv;
type Fetcher = typeof fetch;

const OWNER_UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

function parseMoodleEndpoint(
  value: string | undefined,
): { endpoint: URL; hostname: string } | null {
  if (!value) return null;
  try {
    const base = new URL(value);
    if (
      base.protocol !== "https:" ||
      !base.hostname ||
      base.username ||
      base.password ||
      base.search ||
      base.hash
    )
      return null;
    const basePath = base.pathname.replace(/\/+$/u, "");
    const endpoint = new URL(
      `${basePath}/webservice/rest/server.php`,
      base.origin,
    );
    return { endpoint, hostname: base.hostname.toLowerCase() };
  } catch {
    return null;
  }
}

function isEnabled(env: Environment): boolean {
  return (
    env["SYSTEM_READONLY_PLUGINS_ENABLED"] === "true" &&
    Boolean(env["SYSTEM_CONNECTOR_OWNER_ID"]?.match(OWNER_UUID_PATTERN)) &&
    Boolean(env["MOODLE_WS_TOKEN"]) &&
    parseMoodleEndpoint(env["MOODLE_BASE_URL"]) !== null
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export class MoodleAssignmentsReadOnlyPlugin implements SystemPlugin {
  public readonly manifest: PluginManifest;
  public readonly inputSchema = MoodleInputSchema;
  public readonly outputSchema = MoodleOutputSchema;

  public constructor(
    private readonly request: Fetcher = fetch,
    private readonly env: Environment = process.env,
  ) {
    const configured = parseMoodleEndpoint(env["MOODLE_BASE_URL"]);
    this.manifest = {
      id: "moodle.assignments.readonly",
      version: "1.0.0",
      providerType: "moodle",
      capabilities: ["lms.assignments.read"],
      effect: "read",
      timeoutMs: 15_000,
      maxRetries: 1,
      enabled: isEnabled(env),
      secretRefs: ["MOODLE_WS_TOKEN"],
      allowedExternalHosts: configured ? [configured.hostname] : [],
    };
  }

  public async execute(
    input: unknown,
    context: PluginExecutionContext,
  ): Promise<unknown> {
    const query = MoodleInputSchema.parse(input);
    const configured = parseMoodleEndpoint(this.env["MOODLE_BASE_URL"]);
    const token = this.env["MOODLE_WS_TOKEN"];
    if (!configured || !token) {
      throw new Error(
        "Moodle read-only connector is not configured; set a trusted HTTPS base URL and web-service token.",
      );
    }

    const body = new URLSearchParams({
      wstoken: token,
      wsfunction: "mod_assign_get_assignments",
      moodlewsrestformat: "json",
    });
    for (const [index, courseId] of (query.courseIds ?? []).entries()) {
      body.set(`courseids[${index}]`, String(courseId));
    }
    const response = await this.request(configured.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body,
      redirect: "error",
      signal: context.signal,
    });
    if (!response.ok)
      throw new Error(
        `Moodle read request failed with HTTP ${response.status}.`,
      );

    let payload: Record<string, unknown>;
    try {
      payload = await readBoundedJson(response);
    } catch {
      throw new Error(
        "Moodle returned invalid or oversized JSON for the read request.",
      );
    }
    if (
      !isRecord(payload) ||
      typeof payload["exception"] === "string" ||
      typeof payload["error"] === "string"
    ) {
      throw new Error(
        "Moodle rejected the read request; check token service permissions and course access.",
      );
    }

    const from = Date.parse(query.dueFrom);
    const before = Date.parse(query.dueBefore);
    const courses = Array.isArray(payload["courses"]) ? payload["courses"] : [];
    const assignments: Array<{
      courseId: number;
      courseName: string;
      assignmentId: number;
      title: string;
      dueAt: string;
    }> = [];
    for (const course of courses) {
      if (!isRecord(course) || typeof course["id"] !== "number") continue;
      const courseName =
        typeof course["fullname"] === "string"
          ? course["fullname"]
          : typeof course["shortname"] === "string"
            ? course["shortname"]
            : "";
      if (!courseName) continue;
      const items = Array.isArray(course["assignments"])
        ? course["assignments"]
        : [];
      for (const item of items) {
        if (
          !isRecord(item) ||
          typeof item["id"] !== "number" ||
          typeof item["duedate"] !== "number"
        )
          continue;
        const dueMilliseconds = item["duedate"] * 1000;
        if (
          !Number.isSafeInteger(dueMilliseconds) ||
          dueMilliseconds < from ||
          dueMilliseconds >= before
        )
          continue;
        const title =
          typeof item["name"] === "string" ? item["name"].trim() : "";
        if (!title) continue;
        assignments.push({
          courseId: course["id"],
          courseName: courseName.slice(0, 160),
          assignmentId: item["id"],
          title: title.slice(0, 200),
          dueAt: new Date(dueMilliseconds).toISOString(),
        });
        if (assignments.length > query.limit) {
          return {
            assignments: assignments.slice(0, query.limit),
            truncated: true,
          };
        }
      }
    }
    return { assignments, truncated: false };
  }
}
