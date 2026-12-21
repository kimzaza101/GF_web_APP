import { Inject, Injectable, Logger, Optional } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import {
  REV4_READONLY_CONNECTOR_TOOLS,
  REV4_WRITE_TOOLS,
  CALENDAR_RANGE_ARGUMENTS_SCHEMA,
  resolveCalendarQuestion,
  type CalendarQuery,
  type DeviceCalendarSnapshot,
  type Rev4RunGrant,
  type Rev4WriteExecutorKey,
} from "@secretary/contracts";
import { ProfilesRepository } from "../local-data/profiles.repository.js";
import { PersonalMemoryPreferencesRepository } from "../local-data/personal-memory-preferences.repository.js";
import { TasksRepository } from "../local-data/tasks.repository.js";
import { EventsRepository } from "../local-data/events.repository.js";
import { NotesRepository } from "../local-data/notes.repository.js";
import { PluginRegistry } from "../plugins/plugin-registry.js";
import { LocalSessionService } from "../local-auth/local-session.service.js";
import { assertValidTimeSettings } from "../local-data/time-settings.js";
import {
  Rev4EventStreamError,
  Rev4EventStreamValidator,
} from "./rev4-event-stream.js";
import { signRev4RunGrant } from "./rev4-grant-signature.js";
import { deriveRunGrantExpiry } from "./rev4-grant-limits.js";

export interface ClientRunPayload {
  conversationId: string;
  input: {
    text: string;
  };
  enableAudio?: boolean;
}

export type RunGrantPayload = Rev4RunGrant;

export interface Rev4RunRuntimeOverrides {
  calendarSnapshot?: DeviceCalendarSnapshot;
  runId?: string;
  requestId?: string;
  messageId?: string;
  history?: Array<{ id: string; role: "user" | "assistant"; text: string }>;
  sessionId?: string;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MEMORY_STAGE_INTENT =
  /^\s*(?:ช่วย\s*)?(?:จำว่า|จำไว้ว่า|อย่าลืมว่า|remember(?:\s+that)?|please\s+remember(?:\s+that)?)\s*.+/iu;
const DOCUMENT_QUERY_INTENT =
  /(?:\b(?:file|files|document|documents|pdf|attachment)\b|ไฟล์|เอกสาร)/iu;
const CONNECTOR_LOOKUP_INTENT =
  /(?:\b(?:what|where|show|check|look\s*up|search|read|open|list|find|fetch|get|retrieve|messages?|emails?|inbox|files?|documents?|assignments?|course|grade|due)\b|ดู|เช็ก|เช็ค|ตรวจสอบ|ค้นหา|เปิด|อ่าน|สรุป|ดึง|แสดง|ขอดู|เกรด|คะแนน|งานที่มอบหมาย|ไฟล์|เอกสาร)/iu;
const CONNECTOR_NEGATED_LOOKUP =
  /(?:ไม่(?:ได้)?(?:อยาก|ต้องการ|ต้อง|ให้)?|ยังไม่ต้อง|อย่า|ห้าม|do\s+not|don['’]t|no\s+need\s+to|not\s+asking\s+you\s+to)\s*(?:เช็ก|เช็ค|ดู|อ่าน|ค้น(?:หา)?|ตรวจ(?:สอบ)?|เรียก|ใช้|check|read|look\s*up|search|fetch|open|use)/iu;
const CONNECTOR_WRITE_INTENT =
  /(?:\b(?:send|reply|write|compose|submit|create|edit|update|delete|remove|change|move|mark|complete|reschedule)\b|ส่ง|ตอบกลับ|เขียน|ส่งงาน|สร้าง|แก้(?:ไข)?|ปรับปรุง|เปลี่ยน|ลบ|ย้าย|ทำเครื่องหมาย|ส่งอีเมล)/iu;
const DELETE_WRITE_INTENT = /(?:\b(?:delete|remove)\b|ลบ)/iu;
const REMINDER_WRITE_INTENT =
  /^(?:(?:ช่วย|รบกวน|กรุณา|โปรด|ขอ(?:ให้)?|อยาก(?:ให้)?)\s*)?(?:เตือน|ตั้ง(?:เวลา)?เตือน)|^(?:(?:please|can you|could you|would you|help me)\s*)?(?:remind\s+me\b|set\s+(?:a\s+)?reminder\b)/iu;
const EXTERNAL_SERVICE_INTENT =
  /(?:moodle|\blms\b|gmail|google\s*mail|google\s*calendar|google\s*ปฏิทิน|google\s*drive|\bdrive\b|\binbox\b|อีเมล|เมล|ไดรฟ์)/iu;
const LOCAL_WRITE_COMMAND_INTENT =
  /(?:^(?:(?:ช่วย|รบกวน|กรุณา|โปรด|ขอ(?:ให้)?|อยาก(?:ให้)?)\s*)?(?:เพิ่ม|สร้าง|จด|บันทึก|แก้(?:ไข)?|ปรับปรุง|เปลี่ยน|ย้าย|ทำเครื่องหมาย|ทำให้|เลื่อน|ตั้ง|เสร็จ)|^(?:(?:please|can you|could you|would you|help me)\s*)?(?:add|create|write|edit|update|change|move|mark|complete|finish|reschedule|schedule|set)(?=\s|$|[.,!?])|(?:ขอให้|อยากให้|กรุณา|รบกวน|please|can you|could you|would you|help me|need you to|want you to|i need to|i want to|ขอให้ช่วย).{0,36}(?:เพิ่ม|สร้าง|จด|บันทึก|แก้(?:ไข)?|ปรับปรุง|เปลี่ยน|ย้าย|ทำเครื่องหมาย|ทำให้|เลื่อน|ตั้ง|เสร็จ|add|create|write|edit|update|change|move|mark|complete|finish|reschedule|schedule|set))/iu;
const UPDATE_VERB_INTENT =
  /(?:\b(?:update|edit|change|move|reschedule|rename)\b|แก้(?:ไข)?|ปรับปรุง|เปลี่ยน|ย้าย|เลื่อน)/iu;
const COMPLETE_TASK_INTENT =
  /(?:\b(?:complete|finish|mark\s+(?:as\s+)?done)\b|ทำเครื่องหมาย.{0,40}เสร็จ|เสร็จ(?:แล้ว|สิ้น)|ปิดงาน)/iu;
const NOTE_DOMAIN_INTENT = /(?:โน้ต|บันทึก(?:ช่วยจำ|ข้อความ)?|\bnotes?\b)/iu;
const EVENT_DOMAIN_INTENT =
  /(?:นัด(?:หมาย)?|กิจกรรม|ประชุม|ตารางนัด|\b(?:events?|meetings?|appointments?)\b)/iu;
const TASK_DOMAIN_INTENT =
  /(?:งาน|สิ่งที่ต้องทำ|รายการงาน|\b(?:tasks?|to[- ]dos?)\b)/iu;

const WRITE_QUOTE_PAIRS = new Map([
  ['"', '"'],
  ["'", "'"],
  ["“", "”"],
  ["‘", "’"],
]);
const WRITE_PATCH_CUE =
  /เปลี่ยนชื่อ(?:เป็น)?|ชื่อเป็น|เป็นชื่อ|หัวข้อเป็น|เนื้อหาเป็น|ข้อความเป็น|แก้เป็น|เป็นว่า|รายละเอียดเป็น|คำอธิบายเป็น|ความสำคัญ|(?:วัน)?ครบกำหนด|กำหนดส่ง|สถานที่(?:เป็น|คือ)|ย้ายไปที่|เสร็จ(?:แล้ว|สิ้น)|\b(?:rename|title|content|description|location)\s+to\b|\b(?:high|medium|low)\s+priority\b|\bpriority\b|\b(?:as\s+)?done\b|\bto\s+(?=["“'‘])|เป็น\s*(?=["“'‘])|\b\d{4}-\d{2}-\d{2}\b/iu;

function normalizeWriteTargetTitle(value: string): string {
  return value.normalize("NFC").trim().replace(/\s+/gu, " ").toLowerCase();
}

function writeQuotedSegments(text: string) {
  const segments: Array<{ start: number; end: number; value: string }> = [];
  for (let start = 0; start < text.length; start += 1) {
    const opener = text[start];
    const closer = WRITE_QUOTE_PAIRS.get(opener);
    if (!closer) continue;
    if (
      (opener === "'" || opener === "‘") &&
      /[\p{L}\p{N}]/u.test(text[start - 1] || "")
    ) {
      continue;
    }
    for (let end = start + 1; end < text.length; end += 1) {
      if (text[end] === "\\") {
        end += 1;
        continue;
      }
      if (text[end] !== closer) continue;
      if (
        (closer === "'" || closer === "’") &&
        /[\p{L}\p{N}]/u.test(text[end - 1] || "") &&
        /[\p{L}\p{N}]/u.test(text[end + 1] || "")
      ) {
        continue;
      }
      segments.push({ start, end: end + 1, value: text.slice(start + 1, end) });
      start = end;
      break;
    }
  }
  return segments;
}

function maskWriteQuotedSegments(
  text: string,
  preserveDelimiters = false,
): string {
  let masked = "";
  let previousEnd = 0;
  for (const { start, end } of writeQuotedSegments(text)) {
    masked +=
      text.slice(previousEnd, start) +
      (preserveDelimiters
        ? `${text[start]}${" ".repeat(end - start - 2)}${text[end - 1]}`
        : " ".repeat(end - start));
    previousEnd = end;
  }
  return masked + text.slice(previousEnd);
}

/** Only the target portion may select an ID; new names/content are never targets. */
function parseWriteTargetReference(
  text: string,
  key: Rev4WriteExecutorKey,
):
  ({ expectedVersion?: number } & ({ id: string } | { title: string })) | null {
  const masked = maskWriteQuotedSegments(text, true);
  const patchIndex = masked.search(WRITE_PATCH_CUE);
  const targetRegion = patchIndex < 0 ? text : text.slice(0, patchIndex);
  const versionMatch = /(?:version|เวอร์ชัน|รุ่น)\s*[:=]?\s*(\d+)/iu.exec(
    maskWriteQuotedSegments(targetRegion),
  );
  const expectedVersion = versionMatch ? Number(versionMatch[1]) : undefined;
  if (
    expectedVersion !== undefined &&
    (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1)
  )
    return null;

  const quotedTargets = writeQuotedSegments(targetRegion).map(({ value }) =>
    value.trim(),
  );
  if (quotedTargets.length > 1) return null;
  if (quotedTargets.length === 1) {
    const target = quotedTargets[0];
    return UUID_REGEX.test(target)
      ? { id: target, expectedVersion }
      : { title: normalizeWriteTargetTitle(target), expectedVersion };
  }

  const uuids = [
    ...targetRegion.matchAll(
      /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/giu,
    ),
  ];
  if (uuids.length > 1) return null;
  if (uuids.length === 1) return { id: uuids[0][0], expectedVersion };

  const domain = key.startsWith("tasks.")
    ? /^.*?(?:รายการงาน|สิ่งที่ต้องทำ|to[- ]dos?|tasks?|งาน)\s*/iu
    : key.startsWith("events.")
      ? /^.*?(?:นัดหมาย|นัด|กิจกรรม|ประชุม|events?|meetings?|appointments?)\s*/iu
      : /^.*?(?:โน้ต|บันทึกช่วยจำ|notes?)\s*/iu;
  const target = targetRegion
    .replace(domain, "")
    .replace(
      /^(?:(?:ช่วย|กรุณา|โปรด|please)\s*)?(?:complete|finish|mark)\s+/iu,
      "",
    )
    .replace(/^(?:ชื่อ|เรื่อง|รหัส|id)\s*[:=]?\s*/iu, "")
    .replace(/\s*(?:version|เวอร์ชัน|รุ่น)\s*[:=]?\s*\d+\s*$/iu, "")
    .trim();
  return target
    ? { title: normalizeWriteTargetTitle(target), expectedVersion }
    : null;
}

function connectorServicePattern(pluginId: string): RegExp {
  switch (pluginId) {
    case "google-calendar.readonly":
      return /(?:google\s*calendar|google\s*ปฏิทิน)/iu;
    case "gmail.readonly":
      return /(?:gmail|google\s*mail|\binbox\b|อีเมล|เมล)/iu;
    case "drive.metadata.readonly":
      return /(?:google\s*drive|\bdrive\b|ไดรฟ์)/iu;
    case "moodle.assignments.readonly":
      return /(?:moodle|\blms\b)/iu;
    default:
      return /$a/u;
  }
}

function isExplicitConnectorRead(text: string, pluginId: string): boolean {
  return (
    !CONNECTOR_NEGATED_LOOKUP.test(text) &&
    !CONNECTOR_WRITE_INTENT.test(text) &&
    CONNECTOR_LOOKUP_INTENT.test(text) &&
    connectorServicePattern(pluginId).test(text)
  );
}

export interface CoreInputPayload {
  contractVersion: "r4-ipc/0.2";
  runId: string;
  requestId: string;
  conversationId: string;
  messageId: string;
  epoch: number;
  principal: {
    ownerId: string;
    deviceId: string;
  };
  input: {
    text: string;
    source: "text";
  };
  referenceNow: string;
  timezone: string;
  locale: string;
  deadlineAt: string;
  grantId: string;
  allowedTools: Array<{
    publicName: string;
    executorKey: string;
    schemaVersion: string;
    effect: "read" | "write";
    argumentsSchema: Record<string, unknown>;
  }>;
  history: Array<{ id: string; role: "user" | "assistant"; text: string }>;
  personaKey: string;
}

@Injectable()
export class Rev4RunsService {
  constructor(
    @Optional() private readonly profilesRepository?: ProfilesRepository,
    @Optional()
    private readonly memoryPreferencesRepository?: PersonalMemoryPreferencesRepository,
    @Optional() private readonly plugins?: PluginRegistry,
    @Optional()
    @Inject(LocalSessionService)
    private readonly sessions?: LocalSessionService,
    @Optional() private readonly tasksRepository?: TasksRepository,
    @Optional() private readonly eventsRepository?: EventsRepository,
    @Optional() private readonly notesRepository?: NotesRepository,
  ) {}

  private readonly logger = new Logger(Rev4RunsService.name);
  private readonly gatewayBaseUrl =
    process.env["AI_GATEWAY_URL"] || "http://127.0.0.1:3002";
  private readonly activeAbortControllers = new Map<string, AbortController>();
  private readonly calendarContexts = new Map<
    string,
    {
      ownerId: string;
      deviceId: string;
      epoch: number;
      expiresAt: string;
      timezone: string;
      query: CalendarQuery;
      snapshot?: DeviceCalendarSnapshot;
    }
  >();

  calendarContext(
    runId: string,
    ownerId: string,
    deviceId: string,
    epoch: number,
  ) {
    const context = this.calendarContexts.get(runId);
    if (
      !context ||
      context.ownerId !== ownerId ||
      context.deviceId !== deviceId ||
      context.epoch !== epoch ||
      Date.parse(context.expiresAt) <= Date.now()
    )
      return null;
    return context;
  }
  private readonly activeRunSessionIds = new Map<
    string,
    { sessionId: string; ownerId: string; deviceId: string }
  >();

  private get gatewayToken(): string {
    const token = process.env["AI_GATEWAY_TOKEN"];
    if (!token || Buffer.byteLength(token, "utf8") < 32) {
      throw new Error(
        "AI_GATEWAY_TOKEN must be configured with at least 32 bytes.",
      );
    }
    return token;
  }

  async executeRun(
    payload: ClientRunPayload,
    ownerId: string,
    deviceId: string,
    onEvent?: (event: Record<string, unknown>) => void,
    externalSignal?: AbortSignal,
    runtime: Rev4RunRuntimeOverrides = {},
  ): Promise<{ runId: string; events: Record<string, unknown>[] }> {
    if (!payload?.input || typeof payload.input.text !== "string") {
      throw new Error("Rev4 input must include text.");
    }
    if (
      !UUID_REGEX.test(payload.conversationId) ||
      !UUID_REGEX.test(ownerId) ||
      !UUID_REGEX.test(deviceId)
    ) {
      throw new Error(
        "Rev4 conversation, owner, and device identifiers must be UUIDs.",
      );
    }
    if (
      Object.keys(payload.input).some((key) => key !== "text") ||
      typeof payload.input.text !== "string"
    ) {
      throw new Error("R4-IPC v0.2 accepts text input only.");
    }
    const audioPublishEnabled =
      payload.enableAudio === true &&
      process.env["LOCAL_AUDIO_ENABLED"]?.trim().toLowerCase() === "true" &&
      Boolean(process.env["LOCAL_TTS_AUTH_TOKEN"]?.trim()) &&
      Boolean(runtime.sessionId);
    if (payload.enableAudio === true && !audioPublishEnabled) {
      throw new Error("Audio output is disabled or missing a paired session.");
    }
    if (
      !payload.input.text.trim() ||
      Buffer.byteLength(payload.input.text, "utf8") > 8192
    ) {
      throw new Error("Rev4 text input must be non-empty and at most 8 KiB.");
    }

    const gatewayToken = this.gatewayToken;
    const runId = runtime.runId ?? randomUUID();
    const requestId = runtime.requestId ?? randomUUID();
    const messageId = runtime.messageId ?? randomUUID();
    if (
      !UUID_REGEX.test(runId) ||
      !UUID_REGEX.test(requestId) ||
      !UUID_REGEX.test(messageId)
    ) {
      throw new Error("Rev4 run runtime identifiers must be UUIDs.");
    }
    const grantId = randomUUID();
    const epoch = 1;
    const now = new Date();
    const deadline = deriveRunGrantExpiry(now);
    const profile = this.profilesRepository?.get(ownerId);
    const timezone = profile?.timezone || "Asia/Bangkok";
    const locale = profile?.locale || "th-TH";
    assertValidTimeSettings(timezone, locale);
    const calendarQuery = resolveCalendarQuestion(
      payload.input.text,
      now,
      timezone,
    );
    const memoryPreferences = this.memoryPreferencesRepository?.get(ownerId);
    const memoryFeatureAvailable =
      process.env["LOCAL_MEMORY_ENABLED"] === "true" &&
      process.env["LOCAL_VECTOR_MEMORY_ENABLED"] === "true" &&
      Boolean(process.env["LOCAL_MEMORY_EMBEDDING_MODEL_KEY"]?.trim());
    const memorySearchEnabled =
      memoryFeatureAvailable && memoryPreferences?.search_enabled === true;
    const explicitMemoryStageIntent = MEMORY_STAGE_INTENT.test(
      payload.input.text,
    );
    const memoryStageEnabled =
      memoryFeatureAvailable && explicitMemoryStageIntent;
    const memoryAutoStoreEnabled =
      memoryFeatureAvailable &&
      process.env["LOCAL_MEMORY_AUTO_STORE_ENABLED"] === "true" &&
      memoryPreferences?.automatic_capture_enabled === true &&
      !explicitMemoryStageIntent;
    const documentSearchEnabled =
      process.env["LOCAL_FILE_STORAGE_ENABLED"] === "true" &&
      process.env["LOCAL_DOCUMENT_RAG_ENABLED"] === "true" &&
      DOCUMENT_QUERY_INTENT.test(payload.input.text);
    const requestedConnectorTools = this.getRequestedConnectorTools(
      ownerId,
      payload.input.text,
    );
    const requestedWriteTools = this.getRequestedWriteTools(
      ownerId,
      payload.input.text,
    );
    const nonAudioToolBudget =
      (calendarQuery ? 1 : 3) +
      Number(memorySearchEnabled) +
      Number(memoryStageEnabled) +
      Number(memoryAutoStoreEnabled) +
      Number(documentSearchEnabled);
    const connectorCapacity = Math.max(
      0,
      8 - nonAudioToolBudget - Number(audioPublishEnabled),
    );
    const connectorTools =
      requestedConnectorTools.length <= connectorCapacity
        ? requestedConnectorTools
        : [];
    const writeCapacity = Math.max(
      0,
      connectorCapacity - connectorTools.length,
    );
    const writeTools =
      requestedWriteTools.length <= writeCapacity ? requestedWriteTools : [];

    const grant: RunGrantPayload = signRev4RunGrant({
      issuer: "rev4-system",
      audience: "rev4-ai-core",
      runId,
      requestId,
      ownerId,
      deviceId,
      epoch,
      contractVersion: "r4-ipc/0.2",
      tools: [
        ...(calendarQuery
          ? (["calendar.range.read"] as const)
          : ([
              "agenda.today.read",
              "tasks.today.read",
              "events.today.read",
            ] as const)),
        ...connectorTools.map(({ executorKey }) => executorKey),
        ...writeTools.map(({ executorKey }) => executorKey),
        ...(memorySearchEnabled ? (["memory.search"] as const) : []),
        ...(memoryStageEnabled ? (["memory.stage"] as const) : []),
        ...(memoryAutoStoreEnabled ? (["memory.auto-store"] as const) : []),
        ...(documentSearchEnabled ? (["documents.search"] as const) : []),
        ...(audioPublishEnabled ? (["audio.publish"] as const) : []),
      ],
      serviceScopes: [
        ...(calendarQuery
          ? (["calendar.range.read"] as const)
          : ([
              "agenda.today.read",
              "tasks.today.read",
              "events.today.read",
            ] as const)),
        ...connectorTools.map(({ executorKey }) => executorKey),
        ...writeTools.map(({ executorKey }) => executorKey),
        ...(memorySearchEnabled ? (["memory.search"] as const) : []),
        ...(memoryStageEnabled ? (["memory.stage"] as const) : []),
        ...(memoryAutoStoreEnabled ? (["memory.auto-store"] as const) : []),
        ...(documentSearchEnabled ? (["documents.search"] as const) : []),
        ...(audioPublishEnabled ? (["audio.publish"] as const) : []),
      ],
      toolBudget:
        nonAudioToolBudget + connectorTools.length + writeTools.length,
      issuedAt: now.toISOString(),
      expiresAt: deadline.toISOString(),
      jti: randomUUID(),
    });

    const coreInput: CoreInputPayload = {
      contractVersion: "r4-ipc/0.2",
      runId,
      requestId,
      conversationId: payload.conversationId,
      messageId,
      epoch,
      principal: {
        ownerId,
        deviceId,
      },
      input: {
        text: payload.input.text,
        source: "text",
      },
      referenceNow: now.toISOString(),
      timezone,
      locale,
      deadlineAt: deadline.toISOString(),
      grantId,
      allowedTools: [
        ...(calendarQuery
          ? [
              {
                publicName: "get_calendar_range",
                executorKey: "calendar.range.read",
                schemaVersion: "1",
                effect: "read" as const,
                argumentsSchema: CALENDAR_RANGE_ARGUMENTS_SCHEMA,
              },
            ]
          : []),
        {
          publicName: "get_today_agenda",
          executorKey: "agenda.today.read",
          schemaVersion: "1",
          effect: "read",
          argumentsSchema: {
            type: "object",
            properties: {},
            required: [],
            additionalProperties: false,
          },
        },
        {
          publicName: "get_today_tasks",
          executorKey: "tasks.today.read",
          schemaVersion: "1",
          effect: "read",
          argumentsSchema: {
            type: "object",
            properties: {},
            required: [],
            additionalProperties: false,
          },
        },
        {
          publicName: "get_today_events",
          executorKey: "events.today.read",
          schemaVersion: "1",
          effect: "read",
          argumentsSchema: {
            type: "object",
            properties: {},
            required: [],
            additionalProperties: false,
          },
        },
        ...connectorTools.map(
          ({
            publicName,
            executorKey,
            schemaVersion,
            effect,
            argumentsSchema,
          }) => ({
            publicName,
            executorKey,
            schemaVersion,
            effect,
            argumentsSchema,
          }),
        ),
        ...writeTools,
      ],
      history: runtime.history ?? [],
      personaKey: "default",
    };

    if (calendarQuery)
      coreInput.allowedTools = coreInput.allowedTools.filter(
        (tool) =>
          ![
            "agenda.today.read",
            "tasks.today.read",
            "events.today.read",
          ].includes(tool.executorKey),
      );

    const abortController = new AbortController();
    this.activeAbortControllers.set(runId, abortController);
    if (runtime.sessionId) {
      this.activeRunSessionIds.set(runId, {
        sessionId: runtime.sessionId,
        ownerId,
        deviceId,
      });
    }
    const abortOnExternalSignal = (): void => abortController.abort();

    if (externalSignal) {
      if (externalSignal.aborted) abortController.abort();
      else
        externalSignal.addEventListener("abort", abortOnExternalSignal, {
          once: true,
        });
    }

    try {
      if (
        runtime.sessionId &&
        this.sessions &&
        !this.sessions.isSessionActive(runtime.sessionId, ownerId, deviceId)
      ) {
        throw new Error("Session is not active or has been revoked.");
      }

      const events: Record<string, unknown>[] = [];
      const streamValidator = new Rev4EventStreamValidator(
        runId,
        epoch,
        grant.toolBudget,
        {
          memoryAutoStoreAllowed: memoryAutoStoreEnabled,
          audioPublishAllowed: audioPublishEnabled,
          expectedMessageId: messageId,
        },
      );
      const maxEventLineBytes = 64 * 1024;
      const maxRunEventBytes = 2 * 1024 * 1024;
      let runEventBytes = 0;

      const consumeEventLine = (line: string): void => {
        const lineBytes = Buffer.byteLength(line, "utf8");
        if (lineBytes > maxEventLineBytes) {
          throw new Error("Gateway event line exceeds the Rev4 limit.");
        }
        runEventBytes += lineBytes + 1;
        if (runEventBytes > maxRunEventBytes) {
          throw new Error("Gateway event stream exceeds the Rev4 run limit.");
        }

        const parsed: unknown = JSON.parse(line);
        const event = streamValidator.accept(parsed);
        const eventRecord = event as unknown as Record<string, unknown>;
        events.push(eventRecord);
        onEvent?.(eventRecord);
      };

      if (calendarQuery)
        this.calendarContexts.set(runId, {
          ownerId,
          deviceId,
          epoch,
          expiresAt: deadline.toISOString(),
          timezone,
          query: calendarQuery,
          snapshot: runtime.calendarSnapshot,
        });
      const res = await fetch(`${this.gatewayBaseUrl}/internal/rev4/runs`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${gatewayToken}`,
        },
        body: JSON.stringify({
          coreInput,
          grant,
          options: {
            enableAudio: audioPublishEnabled,
          },
        }),
        signal: abortController.signal,
      });

      if (!res.ok) {
        throw new Error(`Gateway returned HTTP ${res.status}`);
      }

      const reader = res.body?.getReader();
      if (!reader) {
        throw new Error("No readable response body from Gateway");
      }

      const decoder = new TextDecoder("utf8");
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          buffer += decoder.decode();
          break;
        }

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";
        if (Buffer.byteLength(buffer, "utf8") > maxEventLineBytes) {
          throw new Error("Gateway event line exceeds the Rev4 limit.");
        }

        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            consumeEventLine(line);
          } catch (error) {
            if (error instanceof Rev4EventStreamError) {
              this.logger.warn(
                `Rejected invalid Rev4 Gateway event stream: ${error.message}`,
              );
            }
            throw error;
          }
        }
      }

      if (buffer.trim()) {
        try {
          consumeEventLine(buffer.trim());
        } catch (error) {
          if (error instanceof Rev4EventStreamError) {
            this.logger.warn(
              `Rejected invalid Rev4 Gateway event stream: ${error.message}`,
            );
          }
          throw error;
        }
      }

      streamValidator.assertComplete();

      return { runId, events };
    } catch (error) {
      abortController.abort();
      throw error;
    } finally {
      externalSignal?.removeEventListener("abort", abortOnExternalSignal);
      this.activeAbortControllers.delete(runId);
      this.activeRunSessionIds.delete(runId);
      this.calendarContexts.delete(runId);
    }
  }

  private getRequestedConnectorTools(ownerId: string, text: string) {
    const configuredOwnerId = process.env["SYSTEM_CONNECTOR_OWNER_ID"];
    if (
      process.env["SYSTEM_READONLY_PLUGINS_ENABLED"] !== "true" ||
      configuredOwnerId !== ownerId ||
      !this.plugins
    ) {
      return [];
    }
    const enabledPluginIds = new Set(
      this.plugins
        .catalog()
        .filter(({ enabled }) => enabled)
        .map(({ id }) => id),
    );
    return REV4_READONLY_CONNECTOR_TOOLS.filter(
      ({ pluginId }) =>
        enabledPluginIds.has(pluginId) &&
        isExplicitConnectorRead(text, pluginId),
    );
  }

  private getRequestedWriteTools(ownerId: string, text: string) {
    if (process.env["LOCAL_AI_WRITE_TOOLS_ENABLED"] !== "true") {
      return [];
    }
    const normalized = (text || "").normalize("NFC").trim();
    const unquoted = maskWriteQuotedSegments(normalized);
    if (
      !normalized ||
      !LOCAL_WRITE_COMMAND_INTENT.test(unquoted) ||
      DELETE_WRITE_INTENT.test(unquoted) ||
      REMINDER_WRITE_INTENT.test(unquoted) ||
      EXTERNAL_SERVICE_INTENT.test(unquoted) ||
      CONNECTOR_NEGATED_LOOKUP.test(unquoted)
    ) {
      return [];
    }

    let targetKey: Rev4WriteExecutorKey | null = null;
    if (NOTE_DOMAIN_INTENT.test(unquoted)) {
      targetKey = UPDATE_VERB_INTENT.test(unquoted)
        ? "notes.update"
        : "notes.create";
    } else if (EVENT_DOMAIN_INTENT.test(unquoted)) {
      targetKey = UPDATE_VERB_INTENT.test(unquoted)
        ? "events.update"
        : "events.create";
    } else if (
      TASK_DOMAIN_INTENT.test(unquoted) ||
      COMPLETE_TASK_INTENT.test(unquoted)
    ) {
      if (COMPLETE_TASK_INTENT.test(unquoted)) {
        targetKey = "tasks.complete";
      } else if (UPDATE_VERB_INTENT.test(unquoted)) {
        targetKey = "tasks.update";
      } else {
        targetKey = "tasks.create";
      }
    }

    if (!targetKey) {
      return [];
    }

    const baseTool = REV4_WRITE_TOOLS.find(
      (tool) => tool.executorKey === targetKey,
    );
    if (!baseTool) {
      return [];
    }

    return [
      this.enrichWriteToolWithTargetDefaults(ownerId, baseTool, normalized),
    ];
  }

  private enrichWriteToolWithTargetDefaults(
    ownerId: string,
    baseTool: (typeof REV4_WRITE_TOOLS)[number],
    normalizedText: string,
  ) {
    if (
      baseTool.executorKey !== "tasks.update" &&
      baseTool.executorKey !== "tasks.complete" &&
      baseTool.executorKey !== "events.update" &&
      baseTool.executorKey !== "notes.update"
    ) {
      return baseTool;
    }

    const clonedProperties: Record<string, Record<string, unknown>> = {};
    const existingProps =
      (baseTool.argumentsSchema.properties as Record<
        string,
        Record<string, unknown>
      >) ?? {};
    for (const [key, value] of Object.entries(existingProps)) {
      clonedProperties[key] = { ...value };
    }

    const reference = parseWriteTargetReference(
      normalizedText,
      baseTool.executorKey,
    );
    const repository = baseTool.executorKey.startsWith("tasks.")
      ? this.tasksRepository
      : baseTool.executorKey === "events.update"
        ? this.eventsRepository
        : this.notesRepository;
    const candidates =
      !reference || !repository
        ? []
        : "id" in reference
          ? [repository.getById(ownerId, reference.id)].filter(
              (target) => target !== null,
            )
          : repository
              .listWriteTargets(ownerId)
              .filter(
                ({ title }) =>
                  normalizeWriteTargetTitle(title) === reference.title,
              );

    if (candidates.length === 1) {
      clonedProperties["id"] = {
        ...(clonedProperties["id"] ?? { type: "string" }),
        default: candidates[0].id,
      };
      clonedProperties["expected_version"] = {
        ...(clonedProperties["expected_version"] ?? { type: "integer" }),
        default: reference?.expectedVersion ?? candidates[0].version,
      };
    }

    return {
      ...baseTool,
      argumentsSchema: {
        ...baseTool.argumentsSchema,
        properties: clonedProperties,
      },
    };
  }

  getActiveSessionId(runId: string): string | null {
    return this.activeRunSessionIds.get(runId)?.sessionId ?? null;
  }

  getActiveRunsForSession(
    sessionId: string,
  ): Array<{ runId: string; ownerId: string }> {
    return [...this.activeRunSessionIds.entries()]
      .filter(([, active]) => active.sessionId === sessionId)
      .map(([runId, active]) => ({ runId, ownerId: active.ownerId }));
  }

  async cancelRun(runId: string): Promise<{ ok: boolean; cancelled: boolean }> {
    const localController = this.activeAbortControllers.get(runId);
    if (localController) {
      localController.abort();
      this.activeAbortControllers.delete(runId);
    }

    try {
      const res = await fetch(
        `${this.gatewayBaseUrl}/internal/rev4/runs/${runId}/cancel`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${this.gatewayToken}`,
          },
        },
      );
      if (res.ok) {
        const data = await res.json();
        return { ok: true, cancelled: !!data.cancelled };
      }
    } catch (e) {
      this.logger.warn(`Failed to cancel run on gateway: ${e}`);
    }

    return { ok: true, cancelled: !!localController };
  }
}
