import {
  BadRequestException,
  Body,
  Controller,
  ConflictException,
  Inject,
  PayloadTooLargeException,
  Post,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import {
  Rev4AudioPublishReceiptSchema,
  Rev4AudioPublishRequestSchema,
  Rev4ExecuteToolRequestSchema,
  Rev4MemoryAutoStoreReceiptSchema,
  Rev4MemoryAutoStoreRequestSchema,
  Rev4MemoryStageReceiptSchema,
  Rev4MemoryStageRequestSchema,
  Rev4DocumentSearchRequestSchema,
  Rev4DocumentSearchResponseSchema,
  Rev4ToolReceiptSchema,
  Rev4GoogleCalendarOutputSchema,
  Rev4GmailOutputSchema,
  Rev4GoogleDriveOutputSchema,
  Rev4MoodleAssignmentsOutputSchema,
  REV4_READONLY_CONNECTOR_TOOLS,
  REV4_WRITE_TOOLS,
  Rev4VectorMemorySearchRequestSchema,
  Rev4VectorMemorySearchResponseSchema,
  type Rev4AgendaTodayData,
  type Rev4EventsTodayData,
  type Rev4TasksTodayData,
  type Rev4RunGrant,
  type Rev4ToolReceipt,
  type Rev4WriteExecutorKey,
} from "@secretary/contracts";
import type { AgendaTodayResult } from "../local-data/agenda-executor.js";
import { readCalendarRange } from "../local-data/calendar-range.js";
import { EventsRepository } from "../local-data/events.repository.js";
import { CalendarRangeDataSchema } from "@secretary/contracts";
import { AgendaExecutor } from "../local-data/agenda-executor.js";
import { LocalSessionService } from "../local-auth/local-session.service.js";
import { AudioCacheService } from "./audio-cache.service.js";
import { Rev4ConversationRepository } from "./rev4-conversation.repository.js";
import { Rev4RunsService } from "./rev4-runs.service.js";
import { Rev4WriteConfirmationService } from "./rev4-write-confirmation.service.js";
import { PersonalMemoryRepository } from "../local-data/personal-memory.repository.js";
import { PersonalMemoryPreferencesRepository } from "../local-data/personal-memory-preferences.repository.js";
import { LocalFileRepository } from "../local-data/local-file.repository.js";
import { ProfilesRepository } from "../local-data/profiles.repository.js";
import { Rev4GrantExecutionRepository } from "./rev4-grant-execution.repository.js";
import {
  MAX_RUN_GRANT_LIFETIME_MS,
  RUN_GRANT_CLOCK_SKEW_MS,
} from "./rev4-grant-limits.js";
import {
  Rev4GrantKeyConfigurationError,
  verifyRev4RunGrantSignature,
} from "./rev4-grant-signature.js";
import { Rev4SystemPortGuard } from "./rev4-system-port.guard.js";
import {
  PluginExecutionError,
  PluginRegistry,
} from "../plugins/plugin-registry.js";

const MAX_TOOL_RECEIPT_BYTES = 16 * 1024;
function isAgendaExecutorKey(
  value: string,
): value is "agenda.today.read" | "tasks.today.read" | "events.today.read" {
  return [
    "agenda.today.read",
    "tasks.today.read",
    "events.today.read",
  ].includes(value);
}

function isWriteExecutorKey(value: string): value is Rev4WriteExecutorKey {
  return REV4_WRITE_TOOLS.some(({ executorKey }) => executorKey === value);
}

function formatLocalDateTime(value: string, timezone: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new BadRequestException("Agenda contains an invalid timestamp.");
  }

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    calendar: "gregory",
    numberingSystem: "latn",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    timeZoneName: "longOffset",
  }).formatToParts(date);
  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  );
  const zone = values["timeZoneName"];
  const offset =
    zone === "GMT" || zone === "UTC"
      ? "+00:00"
      : /^(?:GMT|UTC)([+-]\d{2}:\d{2})$/.exec(zone || "")?.[1];

  if (!offset) {
    throw new BadRequestException("Agenda timezone offset is unsupported.");
  }

  return (
    String(values["year"]).padStart(4, "0") +
    "-" +
    values["month"] +
    "-" +
    values["day"] +
    "T" +
    values["hour"] +
    ":" +
    values["minute"] +
    ":" +
    values["second"] +
    offset
  );
}

function hashGrant(grant: {
  issuer: string;
  audience: string;
  runId: string;
  requestId: string;
  ownerId: string;
  deviceId: string;
  epoch: number;
  contractVersion: string;
  tools: string[];
  serviceScopes: string[];
  toolBudget: number;
  issuedAt: string;
  expiresAt: string;
  jti: string;
  keyId: string;
}): string {
  return createHash("sha256")
    .update(
      JSON.stringify([
        grant.issuer,
        grant.audience,
        grant.runId,
        grant.requestId,
        grant.ownerId,
        grant.deviceId,
        grant.epoch,
        grant.contractVersion,
        grant.tools,
        grant.serviceScopes,
        grant.toolBudget,
        grant.issuedAt,
        grant.expiresAt,
        grant.jti,
        grant.keyId,
      ]),
    )
    .digest("hex");
}

function mapAgendaData(
  result: AgendaTodayResult,
  runId: string,
  stepId: string,
  receiptId: string,
  executorKey: "agenda.today.read" | "tasks.today.read" | "events.today.read",
): Rev4AgendaTodayData | Rev4TasksTodayData | Rev4EventsTodayData {
  const candidates = {
    tasks: result.tasks.map((task) => ({
      title: task.title,
      status: task.status,
      priority: task.priority,
      due_date: task.due_date,
      due_at_local: task.due_at
        ? formatLocalDateTime(task.due_at, result.timezone)
        : null,
    })),
    events: result.events.map((event) => ({
      title: event.title,
      start_at_local: formatLocalDateTime(event.start_at, result.timezone),
      end_at_local: event.end_at
        ? formatLocalDateTime(event.end_at, result.timezone)
        : null,
    })),
  };
  const selected: Pick<Rev4AgendaTodayData, "tasks" | "events"> = {
    tasks: [],
    events: [],
  };
  let taskIndex = 0;
  let eventIndex = 0;
  let taskBlocked = false;
  let eventBlocked = false;
  let nextKind: "tasks" | "events" = "tasks";

  const makeReceipt = (
    data: Rev4AgendaTodayData | Rev4TasksTodayData | Rev4EventsTodayData,
  ): Rev4ToolReceipt =>
    Rev4ToolReceiptSchema.parse({
      runId,
      stepId,
      receiptId,
      executorKey,
      status: "succeeded",
      effect: "read",
      data,
    });

  const makeData = (truncated: { tasks: boolean; events: boolean }) => {
    if (executorKey === "tasks.today.read") {
      return {
        agenda_date: result.date,
        timezone: result.timezone,
        tasks: selected.tasks,
        truncated: truncated.tasks,
      };
    }
    if (executorKey === "events.today.read") {
      return {
        agenda_date: result.date,
        timezone: result.timezone,
        events: selected.events,
        truncated: truncated.events,
      };
    }
    return {
      agenda_date: result.date,
      timezone: result.timezone,
      tasks: selected.tasks,
      events: selected.events,
      truncated,
    };
  };

  while (true) {
    if (executorKey === "tasks.today.read") {
      eventBlocked = true;
    } else if (executorKey === "events.today.read") {
      taskBlocked = true;
    }
    const canTakeTask = !taskBlocked && taskIndex < candidates.tasks.length;
    const canTakeEvent = !eventBlocked && eventIndex < candidates.events.length;
    if (!canTakeTask && !canTakeEvent) break;

    let kind: "tasks" | "events" = nextKind;
    if (kind === "tasks" ? !canTakeTask : !canTakeEvent) {
      kind = kind === "tasks" ? "events" : "tasks";
    }
    nextKind = kind === "tasks" ? "events" : "tasks";

    if (kind === "tasks") {
      selected.tasks.push(candidates.tasks[taskIndex]);
    } else {
      selected.events.push(candidates.events[eventIndex]);
    }

    const probeData = makeData({ tasks: true, events: true });
    const probe = Rev4ToolReceiptSchema.safeParse({
      runId,
      stepId,
      receiptId,
      executorKey,
      status: "succeeded",
      effect: "read",
      data: probeData,
    });
    if (!probe.success) {
      const lastIndex = selected[kind].length - 1;
      const currentCandidateInvalid = probe.error.issues.some(
        (issue) =>
          issue.path[0] === "data" &&
          issue.path[1] === kind &&
          issue.path[2] === lastIndex,
      );
      if (!currentCandidateInvalid) {
        throw new Error("Rev4 agenda receipt failed contract validation.");
      }
      if (kind === "tasks") {
        selected.tasks.pop();
        taskBlocked = true;
      } else {
        selected.events.pop();
        eventBlocked = true;
      }
      continue;
    }

    const encodedBytes = Buffer.byteLength(JSON.stringify(probe.data), "utf8");
    if (encodedBytes > MAX_TOOL_RECEIPT_BYTES) {
      if (kind === "tasks") {
        selected.tasks.pop();
        taskBlocked = true;
      } else {
        selected.events.pop();
        eventBlocked = true;
      }
      continue;
    }

    if (kind === "tasks") taskIndex += 1;
    else eventIndex += 1;
  }

  const data = makeData({
    tasks:
      result.truncated.tasks ||
      taskBlocked ||
      taskIndex < candidates.tasks.length,
    events:
      result.truncated.events ||
      eventBlocked ||
      eventIndex < candidates.events.length,
  });
  const receipt = makeReceipt(data);
  if (
    Buffer.byteLength(JSON.stringify(receipt), "utf8") > MAX_TOOL_RECEIPT_BYTES
  ) {
    throw new Error("Rev4 agenda receipt exceeded its byte budget.");
  }
  return receipt.data! as
    Rev4AgendaTodayData | Rev4TasksTodayData | Rev4EventsTodayData;
}

@Controller("internal/rev4")
@UseGuards(Rev4SystemPortGuard)
export class Rev4SystemPortController {
  constructor(
    private readonly agendaExecutor: AgendaExecutor,
    @Inject(ProfilesRepository)
    private readonly profilesRepository: ProfilesRepository = new ProfilesRepository(),
    @Inject(Rev4GrantExecutionRepository)
    private readonly grantExecutionRepository: Rev4GrantExecutionRepository = new Rev4GrantExecutionRepository(),
    @Inject(PersonalMemoryRepository)
    private readonly personalMemoryRepository?: PersonalMemoryRepository,
    @Inject(AudioCacheService)
    private readonly audioCache?: AudioCacheService,
    @Inject(Rev4ConversationRepository)
    private readonly conversations?: Rev4ConversationRepository,
    @Inject(Rev4RunsService)
    private readonly runs?: Rev4RunsService,
    @Inject(LocalSessionService)
    private readonly sessions?: LocalSessionService,
    @Inject(PersonalMemoryPreferencesRepository)
    private readonly memoryPreferences?: PersonalMemoryPreferencesRepository,
    @Inject(LocalFileRepository)
    private readonly localFiles?: LocalFileRepository,
    @Optional() private readonly plugins?: PluginRegistry,
    @Optional()
    @Inject(Rev4WriteConfirmationService)
    private readonly writeConfirmations?: Rev4WriteConfirmationService,
  ) {}

  private activeRunSessionId(grant: Rev4RunGrant): string | null {
    if (!this.runs || !this.sessions || !this.conversations) return null;
    const sessionId = this.runs.getActiveSessionId(grant.runId);
    if (!sessionId) return null;
    let run;
    try {
      run = this.conversations.getRun(grant.ownerId, grant.runId);
    } catch {
      return null;
    }
    if (
      run.id !== grant.runId ||
      run.ownerId !== grant.ownerId ||
      run.deviceId !== grant.deviceId ||
      run.epoch !== grant.epoch ||
      !["accepted", "running"].includes(run.state) ||
      !this.sessions.isSessionActive(sessionId, grant.ownerId, grant.deviceId)
    ) {
      return null;
    }
    return sessionId;
  }

  private assertActiveRunSession(grant: Rev4RunGrant): string {
    const sessionId = this.activeRunSessionId(grant);
    if (!sessionId) {
      throw new UnauthorizedException({
        code: "UNAUTHORIZED",
        message: "The run grant is no longer authorized.",
      });
    }
    return sessionId;
  }

  @Post("publish-audio")
  async publishAudio(@Body() body: unknown) {
    const parsed = Rev4AudioPublishRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException("Invalid Rev4 audio publish request.");
    }
    const { grant } = parsed.data;
    let validSignature: boolean;
    try {
      validSignature = verifyRev4RunGrantSignature(grant);
    } catch (error) {
      if (error instanceof Rev4GrantKeyConfigurationError) {
        throw new ServiceUnavailableException(
          "Rev4 grant signature verification is not configured.",
        );
      }
      throw error;
    }
    const now = Date.now();
    const issuedAt = Date.parse(grant.issuedAt);
    const expiresAt = Date.parse(grant.expiresAt);
    if (
      !validSignature ||
      issuedAt > now + RUN_GRANT_CLOCK_SKEW_MS ||
      expiresAt <= now ||
      expiresAt <= issuedAt ||
      expiresAt - issuedAt > MAX_RUN_GRANT_LIFETIME_MS ||
      !grant.tools.includes("audio.publish") ||
      !grant.serviceScopes.includes("audio.publish")
    ) {
      throw new BadRequestException(
        "The run grant does not authorize audio publication.",
      );
    }
    const sessionId = this.assertActiveRunSession(grant);
    if (
      process.env["LOCAL_AUDIO_ENABLED"]?.trim().toLowerCase() !== "true" ||
      !process.env["LOCAL_TTS_AUTH_TOKEN"]?.trim() ||
      !this.audioCache ||
      !this.conversations ||
      !this.runs
    ) {
      throw new ServiceUnavailableException({
        code: "AUDIO_UNAVAILABLE",
        message: "Run audio publication is disabled or misconfigured.",
      });
    }
    const request = parsed.data;
    const run = this.conversations.getRun(grant.ownerId, grant.runId);
    if (
      run.deviceId !== grant.deviceId ||
      run.id !== grant.runId ||
      run.conversationId !== request.conversationId ||
      run.userMessageId !== request.messageId ||
      run.epoch !== grant.epoch ||
      run.state !== "running" ||
      !sessionId
    ) {
      throw new BadRequestException(
        "Audio publication does not match the active System run.",
      );
    }
    const bytes = Buffer.from(request.audioBase64, "base64");
    if (
      bytes.length < 44 ||
      bytes.length > 2 * 1024 * 1024 ||
      bytes.toString("base64") !== request.audioBase64 ||
      bytes.toString("ascii", 0, 4) !== "RIFF" ||
      bytes.toString("ascii", 8, 12) !== "WAVE" ||
      bytes.readUInt32LE(24) !== request.sampleRate
    ) {
      throw new BadRequestException(
        "Audio chunk must be a bounded 24 kHz WAV.",
      );
    }
    let audioObjectId: string;
    try {
      audioObjectId = this.audioCache.storeRunChunk(
        bytes,
        {
          ownerId: grant.ownerId,
          sessionId,
          conversationId: request.conversationId,
          messageId: request.messageId,
          runId: grant.runId,
          chunkId: request.chunkId,
          chunkIndex: request.chunkIndex,
        },
        { sampleRate: request.sampleRate, durationMs: request.durationMs },
      );
    } catch (error) {
      if (
        error instanceof Error &&
        error.message === "AUDIO_CHUNK_REPLAY_CONFLICT"
      ) {
        throw new ConflictException(
          "Audio chunk replay does not match the original.",
        );
      }
      if (
        error instanceof RangeError &&
        error.message === "AUDIO_CHUNK_OUT_OF_ORDER"
      ) {
        throw new ConflictException("Audio chunks must be published in order.");
      }
      if (error instanceof RangeError) {
        throw new PayloadTooLargeException(
          "Audio chunk sequence or size limit was reached.",
        );
      }
      throw error;
    }
    return Rev4AudioPublishReceiptSchema.parse({ audioObjectId });
  }

  @Post("stage-memory")
  async stageMemory(@Body() body: unknown) {
    const parsed = Rev4MemoryStageRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException("Invalid Rev4 Memory staging request.");
    }
    const { grant, candidate } = parsed.data;
    let validSignature: boolean;
    try {
      validSignature = verifyRev4RunGrantSignature(grant);
    } catch (error) {
      if (error instanceof Rev4GrantKeyConfigurationError) {
        throw new ServiceUnavailableException(
          "Rev4 grant signature verification is not configured.",
        );
      }
      throw error;
    }
    const now = Date.now();
    const issuedAt = Date.parse(grant.issuedAt);
    const expiresAt = Date.parse(grant.expiresAt);
    if (
      !validSignature ||
      issuedAt > now + RUN_GRANT_CLOCK_SKEW_MS ||
      expiresAt <= now ||
      expiresAt <= issuedAt ||
      expiresAt - issuedAt > MAX_RUN_GRANT_LIFETIME_MS ||
      !grant.tools.includes("memory.stage") ||
      !grant.serviceScopes.includes("memory.stage") ||
      candidate.source_run_id !== grant.runId
    ) {
      throw new BadRequestException(
        "The run grant does not authorize Memory staging.",
      );
    }
    this.assertActiveRunSession(grant);
    const configuredModelKey = process.env["LOCAL_MEMORY_EMBEDDING_MODEL_KEY"];
    if (
      process.env["LOCAL_MEMORY_ENABLED"] !== "true" ||
      process.env["LOCAL_VECTOR_MEMORY_ENABLED"] !== "true" ||
      !configuredModelKey ||
      configuredModelKey !== parsed.data.embeddingModelKey ||
      !this.personalMemoryRepository
    ) {
      throw new ServiceUnavailableException({
        code: "MEMORY_UNAVAILABLE",
        message: "Local vector Memory staging is disabled or misconfigured.",
      });
    }

    const requestHash = createHash("sha256")
      .update(
        JSON.stringify([
          hashGrant(grant),
          parsed.data.stepId,
          candidate,
          parsed.data.embeddingModelKey,
          parsed.data.embedding,
        ]),
      )
      .digest("hex");
    const result = this.grantExecutionRepository.executeBudgetedStep({
      jti: grant.jti,
      runId: grant.runId,
      grantHash: hashGrant(grant),
      stepId: parsed.data.stepId,
      requestHash,
      toolBudget: grant.toolBudget,
      execute: () => {
        const item = this.personalMemoryRepository!.createCandidate(
          grant.ownerId,
          candidate,
        );
        if (
          !this.personalMemoryRepository!.storeEmbedding(
            grant.ownerId,
            item.id,
            parsed.data.embeddingModelKey,
            parsed.data.embedding,
          )
        ) {
          throw new Error("MEMORY_SOURCE_NOT_FOUND");
        }
        return {
          candidateId: item.id,
          receiptId: randomUUID(),
          status: "pending" as const,
        };
      },
      parseReceipt: (receipt) => Rev4MemoryStageReceiptSchema.parse(receipt),
    });
    if (!result) {
      throw new ServiceUnavailableException({
        code: "UNAUTHORIZED",
        message: "The run grant could not be bound to a staging receipt.",
      });
    }
    if ("rejected" in result) {
      const code =
        result.rejected === "budget_exceeded"
          ? "TOOL_BUDGET_EXCEEDED"
          : "UNAUTHORIZED";
      throw new ServiceUnavailableException({
        code,
        message: "Memory staging was rejected by the run execution ledger.",
      });
    }
    return result.receipt;
  }

  @Post("auto-store-memory")
  async autoStoreMemory(@Body() body: unknown) {
    const parsed = Rev4MemoryAutoStoreRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException("Invalid Rev4 automatic Memory request.");
    }
    const { grant, candidate } = parsed.data;
    let validSignature: boolean;
    try {
      validSignature = verifyRev4RunGrantSignature(grant);
    } catch (error) {
      if (error instanceof Rev4GrantKeyConfigurationError) {
        throw new ServiceUnavailableException(
          "Rev4 grant signature verification is not configured.",
        );
      }
      throw error;
    }
    const now = Date.now();
    const issuedAt = Date.parse(grant.issuedAt);
    const expiresAt = Date.parse(grant.expiresAt);
    if (
      !validSignature ||
      issuedAt > now + RUN_GRANT_CLOCK_SKEW_MS ||
      expiresAt <= now ||
      expiresAt <= issuedAt ||
      expiresAt - issuedAt > MAX_RUN_GRANT_LIFETIME_MS ||
      !grant.tools.includes("memory.auto-store") ||
      !grant.serviceScopes.includes("memory.auto-store") ||
      candidate.source_run_id !== grant.runId ||
      parsed.data.stepId !== automaticMemoryStepId(grant.requestId)
    ) {
      throw new BadRequestException(
        "The run grant does not authorize automatic Memory policy.",
      );
    }
    this.assertActiveRunSession(grant);
    const configuredModelKey = process.env["LOCAL_MEMORY_EMBEDDING_MODEL_KEY"];
    if (
      process.env["LOCAL_MEMORY_ENABLED"] !== "true" ||
      process.env["LOCAL_VECTOR_MEMORY_ENABLED"] !== "true" ||
      process.env["LOCAL_MEMORY_AUTO_STORE_ENABLED"] !== "true" ||
      !configuredModelKey ||
      configuredModelKey !== parsed.data.embeddingModelKey ||
      !this.personalMemoryRepository ||
      this.memoryPreferences?.get(grant.ownerId).automatic_capture_enabled !==
        true
    ) {
      throw new ServiceUnavailableException({
        code: "MEMORY_UNAVAILABLE",
        message: "Automatic local Memory policy is disabled or misconfigured.",
      });
    }

    const requestHash = createHash("sha256")
      .update(
        JSON.stringify([
          hashGrant(grant),
          parsed.data.stepId,
          candidate,
          parsed.data.embeddingModelKey,
          parsed.data.embedding,
        ]),
      )
      .digest("hex");
    const result = this.grantExecutionRepository.executeBudgetedStep({
      jti: grant.jti,
      runId: grant.runId,
      grantHash: hashGrant(grant),
      stepId: parsed.data.stepId,
      requestHash,
      toolBudget: grant.toolBudget,
      execute: () => ({
        ...this.personalMemoryRepository!.applyAutomaticPolicy(
          grant.ownerId,
          candidate,
          parsed.data.embeddingModelKey,
          parsed.data.embedding,
        ),
        receiptId: randomUUID(),
      }),
      parseReceipt: (receipt) =>
        Rev4MemoryAutoStoreReceiptSchema.parse(receipt),
    });
    if (!result) {
      throw new ServiceUnavailableException({
        code: "UNAUTHORIZED",
        message:
          "The run grant could not be bound to an automatic Memory receipt.",
      });
    }
    if ("rejected" in result) {
      const code =
        result.rejected === "budget_exceeded"
          ? "TOOL_BUDGET_EXCEEDED"
          : "UNAUTHORIZED";
      throw new ServiceUnavailableException({
        code,
        message:
          "Automatic Memory policy was rejected by the run execution ledger.",
      });
    }
    return result.receipt;
  }

  @Post("search-context")
  async searchContext(@Body() body: unknown) {
    const parsed = Rev4VectorMemorySearchRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(
        "Invalid Rev4 vector memory search request.",
      );
    }
    const { grant } = parsed.data;
    let validSignature: boolean;
    try {
      validSignature = verifyRev4RunGrantSignature(grant);
    } catch (error) {
      if (error instanceof Rev4GrantKeyConfigurationError) {
        throw new ServiceUnavailableException(
          "Rev4 grant signature verification is not configured.",
        );
      }
      throw error;
    }
    if (
      !validSignature ||
      Date.parse(grant.expiresAt) <= Date.now() ||
      !grant.tools.includes("memory.search") ||
      !grant.serviceScopes.includes("memory.search")
    ) {
      throw new BadRequestException(
        "The run grant does not authorize memory search.",
      );
    }
    this.assertActiveRunSession(grant);
    if (
      process.env["LOCAL_MEMORY_ENABLED"] !== "true" ||
      process.env["LOCAL_VECTOR_MEMORY_ENABLED"] !== "true" ||
      !this.personalMemoryRepository ||
      this.memoryPreferences?.get(grant.ownerId).search_enabled !== true
    ) {
      throw new ServiceUnavailableException({
        code: "MEMORY_UNAVAILABLE",
        message: "Local vector Memory is disabled.",
      });
    }
    const requestHash = createHash("sha256")
      .update(
        JSON.stringify([
          hashGrant(grant),
          parsed.data.stepId,
          parsed.data.embeddingModelKey,
          parsed.data.queryVector,
          parsed.data.maxResults,
        ]),
      )
      .digest("hex");
    const response = this.grantExecutionRepository.executeBudgetedStep({
      jti: grant.jti,
      runId: grant.runId,
      grantHash: hashGrant(grant),
      stepId: parsed.data.stepId,
      requestHash,
      toolBudget: grant.toolBudget,
      execute: () => ({
        items: this.personalMemoryRepository!.searchVector({
          ownerId: grant.ownerId,
          embeddingModelKey: parsed.data.embeddingModelKey,
          queryVector: parsed.data.queryVector,
          referenceNow: grant.issuedAt,
          limit: parsed.data.maxResults,
        }),
      }),
      parseReceipt: (receipt) =>
        Rev4VectorMemorySearchResponseSchema.parse(receipt),
    });
    if (!response) {
      throw new ServiceUnavailableException({
        code: "UNAUTHORIZED",
        message: "The run grant could not be bound to a search receipt.",
      });
    }
    if ("rejected" in response) {
      const code =
        response.rejected === "budget_exceeded"
          ? "TOOL_BUDGET_EXCEEDED"
          : "UNAUTHORIZED";
      throw new ServiceUnavailableException({
        code,
        message: "Memory search was rejected by the run execution ledger.",
      });
    }
    return response.receipt;
  }

  @Post("search-documents")
  async searchDocuments(@Body() body: unknown) {
    const parsed = Rev4DocumentSearchRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException("Invalid Rev4 document search request.");
    }
    const { grant } = parsed.data;
    let validSignature: boolean;
    try {
      validSignature = verifyRev4RunGrantSignature(grant);
    } catch (error) {
      if (error instanceof Rev4GrantKeyConfigurationError) {
        throw new ServiceUnavailableException(
          "Rev4 grant signature verification is not configured.",
        );
      }
      throw error;
    }
    const now = Date.now();
    const issuedAt = Date.parse(grant.issuedAt);
    const expiresAt = Date.parse(grant.expiresAt);
    if (
      !validSignature ||
      issuedAt > now + RUN_GRANT_CLOCK_SKEW_MS ||
      expiresAt <= now ||
      expiresAt <= issuedAt ||
      expiresAt - issuedAt > MAX_RUN_GRANT_LIFETIME_MS ||
      !grant.tools.includes("documents.search") ||
      !grant.serviceScopes.includes("documents.search")
    ) {
      throw new BadRequestException(
        "The run grant does not authorize document search.",
      );
    }
    this.assertActiveRunSession(grant);
    if (
      process.env["LOCAL_FILE_STORAGE_ENABLED"] !== "true" ||
      process.env["LOCAL_DOCUMENT_RAG_ENABLED"] !== "true" ||
      !this.localFiles
    ) {
      throw new ServiceUnavailableException({
        code: "DOCUMENTS_UNAVAILABLE",
        message: "Local document search is disabled.",
      });
    }
    const requestHash = createHash("sha256")
      .update(
        JSON.stringify([
          hashGrant(grant),
          parsed.data.stepId,
          parsed.data.query,
          parsed.data.maxResults,
        ]),
      )
      .digest("hex");
    const response = this.grantExecutionRepository.executeBudgetedStep({
      jti: grant.jti,
      runId: grant.runId,
      grantHash: hashGrant(grant),
      stepId: parsed.data.stepId,
      requestHash,
      toolBudget: grant.toolBudget,
      execute: () => ({
        items: this.localFiles!.searchDocuments(
          grant.ownerId,
          parsed.data.query,
          parsed.data.maxResults,
        ),
      }),
      parseReceipt: (receipt) =>
        Rev4DocumentSearchResponseSchema.parse(receipt),
    });
    if (!response) {
      throw new ServiceUnavailableException({
        code: "UNAUTHORIZED",
        message: "The run grant could not be bound to a document receipt.",
      });
    }
    if ("rejected" in response) {
      const code =
        response.rejected === "budget_exceeded"
          ? "TOOL_BUDGET_EXCEEDED"
          : "UNAUTHORIZED";
      throw new ServiceUnavailableException({
        code,
        message: "Document search was rejected by the run execution ledger.",
      });
    }
    return response.receipt;
  }

  @Post("execute-tool")
  async executeTool(@Body() body: unknown): Promise<Rev4ToolReceipt> {
    const parsed = Rev4ExecuteToolRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException("Invalid Rev4 execute-tool request.");
    }
    const { proposal, grant } = parsed.data;
    const proposalEffect = isWriteExecutorKey(proposal.executorKey)
      ? ("write" as const)
      : ("read" as const);
    const rejected = (errorCode: Rev4ToolReceipt["errorCode"]) =>
      Rev4ToolReceiptSchema.parse({
        runId: proposal.runId,
        stepId: proposal.stepId,
        receiptId: randomUUID(),
        executorKey: proposal.executorKey,
        status: "rejected",
        effect: proposalEffect,
        errorCode,
      });

    let validSignature: boolean;
    try {
      validSignature = verifyRev4RunGrantSignature(grant);
    } catch (error) {
      if (error instanceof Rev4GrantKeyConfigurationError) {
        throw new ServiceUnavailableException(
          "Rev4 grant signature verification is not configured.",
        );
      }
      throw error;
    }
    if (!validSignature) {
      return rejected("UNAUTHORIZED");
    }

    if (proposal.runId !== grant.runId || proposal.epoch !== grant.epoch) {
      return rejected("UNAUTHORIZED");
    }

    const issuedAt = Date.parse(grant.issuedAt);
    const expiresAt = Date.parse(grant.expiresAt);
    const now = Date.now();
    if (
      issuedAt > now + RUN_GRANT_CLOCK_SKEW_MS ||
      expiresAt <= now ||
      expiresAt <= issuedAt ||
      expiresAt - issuedAt > MAX_RUN_GRANT_LIFETIME_MS
    ) {
      return rejected("RUN_EXPIRED");
    }

    if (!this.activeRunSessionId(grant)) {
      return rejected("UNAUTHORIZED");
    }

    if (
      !grant.tools.includes(proposal.executorKey) ||
      !grant.serviceScopes.includes(proposal.executorKey)
    ) {
      return rejected("TOOL_NOT_ALLOWED");
    }

    const timezone =
      this.profilesRepository.get(grant.ownerId)?.timezone || "Asia/Bangkok";
    const requestHash = createHash("sha256")
      .update(
        JSON.stringify([
          proposal.runId,
          proposal.epoch,
          proposal.stepId,
          proposal.executorKey,
          proposal.schemaVersion,
          proposal.arguments,
          grant.issuer,
          grant.audience,
          grant.runId,
          grant.requestId,
          grant.ownerId,
          grant.deviceId,
          grant.epoch,
          grant.contractVersion,
          grant.tools,
          grant.serviceScopes,
          grant.toolBudget,
          grant.issuedAt,
          grant.expiresAt,
          grant.jti,
          grant.keyId,
        ]),
      )
      .digest("hex");
    const grantHash = createHash("sha256")
      .update(
        JSON.stringify([
          grant.issuer,
          grant.audience,
          grant.runId,
          grant.requestId,
          grant.ownerId,
          grant.deviceId,
          grant.epoch,
          grant.contractVersion,
          grant.tools,
          grant.serviceScopes,
          grant.toolBudget,
          grant.issuedAt,
          grant.expiresAt,
          grant.jti,
          grant.keyId,
        ]),
      )
      .digest("hex");
    const connectorTool = REV4_READONLY_CONNECTOR_TOOLS.find(
      ({ executorKey }) => executorKey === proposal.executorKey,
    );
    if (connectorTool) {
      return this.executeReadOnlyConnector({
        proposal,
        grant,
        connectorTool,
        requestHash,
        grantHash,
        rejected,
      });
    }
    if (isWriteExecutorKey(proposal.executorKey)) {
      if (
        process.env["LOCAL_AI_WRITE_TOOLS_ENABLED"] !== "true" ||
        !this.writeConfirmations ||
        !this.conversations
      ) {
        return rejected("TOOL_NOT_ALLOWED");
      }
      const writeExecutorKey = proposal.executorKey;
      const run = this.conversations.getRun(grant.ownerId, grant.runId);
      const execution =
        this.grantExecutionRepository.executeBudgetedStep<Rev4ToolReceipt>({
          jti: grant.jti,
          runId: grant.runId,
          grantHash,
          stepId: proposal.stepId,
          requestHash,
          toolBudget: grant.toolBudget,
          execute: () => {
            const confirmation = this.writeConfirmations!.stageProposal({
              ownerId: grant.ownerId,
              runId: grant.runId,
              conversationId: run.conversationId,
              stepId: proposal.stepId,
              toolName: writeExecutorKey,
              args: proposal.arguments as Record<string, unknown>,
            });
            return {
              runId: proposal.runId,
              stepId: proposal.stepId,
              receiptId: randomUUID(),
              executorKey: writeExecutorKey,
              status: "awaiting_confirmation" as const,
              effect: "write" as const,
              confirmation,
              errorCode: "CONFIRMATION_REQUIRED" as const,
            };
          },
          parseReceipt: (receipt) => Rev4ToolReceiptSchema.parse(receipt),
        });
      if (!execution) return rejected("UNAUTHORIZED");
      if ("rejected" in execution) {
        return rejected(
          execution.rejected === "budget_exceeded"
            ? "TOOL_BUDGET_EXCEEDED"
            : "UNAUTHORIZED",
        );
      }
      return execution.receipt;
    }
    if (proposal.executorKey === "calendar.range.read") {
      const context = this.runs?.calendarContext(
        grant.runId,
        grant.ownerId,
        grant.deviceId,
        grant.epoch,
      );
      if (
        !context ||
        JSON.stringify(proposal.arguments) !== JSON.stringify(context.query)
      )
        return rejected("INVALID_ARGUMENTS");
      const execution =
        this.grantExecutionRepository.executeBudgetedStep<Rev4ToolReceipt>({
          jti: grant.jti,
          runId: grant.runId,
          grantHash,
          stepId: proposal.stepId,
          requestHash,
          toolBudget: grant.toolBudget,
          execute: () => ({
            runId: proposal.runId,
            stepId: proposal.stepId,
            receiptId: randomUUID(),
            executorKey: "calendar.range.read",
            status: "succeeded",
            effect: "read",
            data: CalendarRangeDataSchema.parse(
              readCalendarRange(
                new EventsRepository(),
                grant.ownerId,
                context.query,
                context.timezone,
                context.snapshot,
              ),
            ),
          }),
          parseReceipt: (receipt) => Rev4ToolReceiptSchema.parse(receipt),
        });
      if (!execution || "rejected" in execution)
        return rejected("UNAUTHORIZED");
      return execution.receipt;
    }
    if (!isAgendaExecutorKey(proposal.executorKey)) {
      return rejected("TOOL_NOT_ALLOWED");
    }
    const agendaExecutorKey = proposal.executorKey;
    const execution =
      this.grantExecutionRepository.executeBudgetedStep<Rev4ToolReceipt>({
        jti: grant.jti,
        runId: grant.runId,
        grantHash,
        stepId: proposal.stepId,
        requestHash,
        toolBudget: grant.toolBudget,
        execute: () => {
          const agendaResult = this.agendaExecutor.executeTodayAgenda({
            ownerId: grant.ownerId,
            referenceNow: grant.issuedAt,
            timezone,
          });
          const receiptId = randomUUID();
          const data = mapAgendaData(
            agendaResult,
            proposal.runId,
            proposal.stepId,
            receiptId,
            agendaExecutorKey,
          );
          return {
            runId: proposal.runId,
            stepId: proposal.stepId,
            receiptId,
            executorKey: agendaExecutorKey,
            status: "succeeded" as const,
            effect: "read" as const,
            data,
          };
        },
        parseReceipt: (receipt) => Rev4ToolReceiptSchema.parse(receipt),
      });
    if (!execution) return rejected("UNAUTHORIZED");
    if ("rejected" in execution) {
      return rejected(
        execution.rejected === "budget_exceeded"
          ? "TOOL_BUDGET_EXCEEDED"
          : "UNAUTHORIZED",
      );
    }
    return execution.receipt;
  }

  private async executeReadOnlyConnector(options: {
    proposal: {
      runId: string;
      epoch: number;
      stepId: string;
      executorKey: string;
      schemaVersion: "1";
      arguments: unknown;
    };
    grant: {
      jti: string;
      runId: string;
      ownerId: string;
      tools: string[];
      serviceScopes: string[];
      toolBudget: number;
    };
    connectorTool: (typeof REV4_READONLY_CONNECTOR_TOOLS)[number];
    requestHash: string;
    grantHash: string;
    rejected: (errorCode: Rev4ToolReceipt["errorCode"]) => Rev4ToolReceipt;
  }): Promise<Rev4ToolReceipt> {
    const { connectorTool, grant, proposal } = options;
    const configuredOwnerId = process.env["SYSTEM_CONNECTOR_OWNER_ID"];
    const plugin = this.plugins
      ?.catalog()
      .find(({ id }) => id === connectorTool.pluginId);
    if (
      process.env["SYSTEM_READONLY_PLUGINS_ENABLED"] !== "true" ||
      configuredOwnerId !== grant.ownerId ||
      !plugin?.enabled ||
      !this.plugins
    ) {
      return options.rejected("CONNECTOR_UNAVAILABLE");
    }

    const outputSchemaByExecutor = {
      "plugin.google-calendar.read": Rev4GoogleCalendarOutputSchema,
      "plugin.gmail.read": Rev4GmailOutputSchema,
      "plugin.google-drive.read": Rev4GoogleDriveOutputSchema,
      "plugin.moodle.read": Rev4MoodleAssignmentsOutputSchema,
    } as const;
    const outputSchema =
      outputSchemaByExecutor[
        connectorTool.executorKey as keyof typeof outputSchemaByExecutor
      ];
    if (!outputSchema) return options.rejected("TOOL_NOT_ALLOWED");

    const execution =
      await this.grantExecutionRepository.executeBudgetedStepAsync<Rev4ToolReceipt>(
        {
          jti: grant.jti,
          runId: grant.runId,
          grantHash: options.grantHash,
          stepId: proposal.stepId,
          requestHash: options.requestHash,
          toolBudget: grant.toolBudget,
          waitTimeoutMs: (plugin?.timeoutMs ?? 15_000) + 1_000,
          execute: async () => {
            const data = outputSchema.parse(
              await this.plugins!.invoke(
                connectorTool.pluginId,
                grant.ownerId,
                proposal.arguments,
              ),
            );
            const receipt = Rev4ToolReceiptSchema.parse({
              runId: proposal.runId,
              stepId: proposal.stepId,
              receiptId: randomUUID(),
              executorKey: proposal.executorKey,
              status: "succeeded",
              effect: "read",
              data,
            });
            if (
              Buffer.byteLength(JSON.stringify(receipt), "utf8") >
              MAX_TOOL_RECEIPT_BYTES
            ) {
              throw new Error("Connector receipt exceeded its byte budget.");
            }
            return receipt;
          },
          parseReceipt: (receipt) => Rev4ToolReceiptSchema.parse(receipt),
          onError: (error) => {
            const unavailable =
              error instanceof PluginExecutionError &&
              error.code === "PLUGIN_UNAVAILABLE";
            const invalid =
              error instanceof PluginExecutionError &&
              error.code === "PLUGIN_INPUT_INVALID";
            return Rev4ToolReceiptSchema.parse({
              runId: proposal.runId,
              stepId: proposal.stepId,
              receiptId: randomUUID(),
              executorKey: proposal.executorKey,
              status: unavailable || invalid ? "rejected" : "failed",
              effect: "read",
              errorCode: unavailable
                ? "CONNECTOR_UNAVAILABLE"
                : invalid
                  ? "INVALID_ARGUMENTS"
                  : "CONNECTOR_FAILED",
            });
          },
        },
      );

    if (!execution) return options.rejected("UNAUTHORIZED");
    if ("rejected" in execution) {
      const errorCode =
        execution.rejected === "budget_exceeded"
          ? "TOOL_BUDGET_EXCEEDED"
          : execution.rejected === "grant_mismatch"
            ? "UNAUTHORIZED"
            : "CONNECTOR_FAILED";
      return options.rejected(errorCode);
    }
    return execution.receipt;
  }
}

function automaticMemoryStepId(requestId: string): string {
  const bytes = createHash("sha256")
    .update(`gf-web-app/rev4/memory-auto-store/${requestId}`)
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
