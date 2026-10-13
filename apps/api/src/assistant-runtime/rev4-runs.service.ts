import { Injectable, Logger, Optional } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import {
  REV4_READONLY_CONNECTOR_TOOLS,
  type Rev4RunGrant,
} from "@secretary/contracts";
import { ProfilesRepository } from "../local-data/profiles.repository.js";
import { PersonalMemoryPreferencesRepository } from "../local-data/personal-memory-preferences.repository.js";
import { PluginRegistry } from "../plugins/plugin-registry.js";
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
    source?: "text" | "voice";
    audioObjectId?: string;
  };
  enableAudio?: boolean;
}

export type RunGrantPayload = Rev4RunGrant;

export interface Rev4RunRuntimeOverrides {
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
    source: "text" | "voice";
    audioObjectId?: string;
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
  ) {}

  private readonly logger = new Logger(Rev4RunsService.name);
  private readonly gatewayBaseUrl =
    process.env["AI_GATEWAY_URL"] || "http://127.0.0.1:3002";
  private readonly activeAbortControllers = new Map<string, AbortController>();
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
      (payload.input.source ?? "text") !== "text" ||
      payload.input.audioObjectId !== undefined
    ) {
      throw new Error("Audio input is disabled in R4-IPC v0.2.");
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
    const nonAudioToolBudget =
      3 +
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
        "agenda.today.read",
        "tasks.today.read",
        "events.today.read",
        ...connectorTools.map(({ executorKey }) => executorKey),
        ...(memorySearchEnabled ? (["memory.search"] as const) : []),
        ...(memoryStageEnabled ? (["memory.stage"] as const) : []),
        ...(memoryAutoStoreEnabled ? (["memory.auto-store"] as const) : []),
        ...(documentSearchEnabled ? (["documents.search"] as const) : []),
        ...(audioPublishEnabled ? (["audio.publish"] as const) : []),
      ],
      serviceScopes: [
        "agenda.today.read",
        "tasks.today.read",
        "events.today.read",
        ...connectorTools.map(({ executorKey }) => executorKey),
        ...(memorySearchEnabled ? (["memory.search"] as const) : []),
        ...(memoryStageEnabled ? (["memory.stage"] as const) : []),
        ...(memoryAutoStoreEnabled ? (["memory.auto-store"] as const) : []),
        ...(documentSearchEnabled ? (["documents.search"] as const) : []),
        ...(audioPublishEnabled ? (["audio.publish"] as const) : []),
      ],
      toolBudget: nonAudioToolBudget + connectorTools.length,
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
      ],
      history: runtime.history ?? [],
      personaKey: "default",
    };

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

    try {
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
