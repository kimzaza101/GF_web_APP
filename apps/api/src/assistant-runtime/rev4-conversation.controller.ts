import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  Inject,
  Optional,
  Param,
  PayloadTooLargeException,
  Post,
  Query,
  Req,
  Res,
  ServiceUnavailableException,
  UseGuards,
} from "@nestjs/common";
import { DeviceCalendarSnapshotSchema } from "@secretary/contracts";
import type { ServerResponse } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import {
  bearerToken,
  LocalSessionGuard,
  type LocalAuthenticatedRequest,
} from "../local-auth/local-session.guard.js";
import { LocalSessionService } from "../local-auth/local-session.service.js";
import { Rev4ConversationService } from "./rev4-conversation.service.js";
import { Rev4WriteConfirmationService } from "./rev4-write-confirmation.service.js";
import { AudioCacheService } from "./audio-cache.service.js";
import {
  Rev4ConversationActiveRunResponseSchema,
  Rev4RecoveryTombstonePageSchema,
  Rev4RecoveryTombstoneReleaseRequestSchema,
  Rev4RunEventBatchSchema,
  Rev4RunStatusSchema,
  Rev4WriteCancelRequestSchema,
  Rev4WriteConfirmRequestSchema,
  REV4_RELAY_EVENT_BATCH_MAX_ITEMS,
} from "@secretary/contracts";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SESSION_RECHECK_MS = 5_000;
const RELAY_EVENT_BATCH_MAX_BYTES = 72 * 1024;
const RELAY_EVENT_BATCH_WAIT_MS = 1750;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function assertOnlyKeys(
  value: Record<string, unknown>,
  allowed: readonly string[],
): void {
  if (Object.keys(value).some((key) => !allowed.includes(key))) {
    throw new BadRequestException("Request contains unsupported fields.");
  }
}

@Controller("conversations")
@UseGuards(LocalSessionGuard)
export class Rev4ConversationController {
  constructor(
    private readonly conversations: Rev4ConversationService,
    private readonly audioCache: AudioCacheService,
    @Optional()
    @Inject(Rev4WriteConfirmationService)
    private readonly writeConfirmations?: Rev4WriteConfirmationService,
  ) {}

  @Post()
  createConversation(
    @Req() request: LocalAuthenticatedRequest,
    @Body() body: unknown,
  ) {
    if (!isRecord(body))
      throw new BadRequestException("Body must be an object.");
    assertOnlyKeys(body, []);
    const principal = this.principal(request);
    return this.conversations.createConversation(principal.ownerId);
  }

  @Get()
  listConversations(@Req() request: LocalAuthenticatedRequest) {
    return this.conversations.listConversations(
      this.principal(request).ownerId,
    );
  }

  @Get("recovery/tombstones")
  async listRecoveryTombstones(
    @Req() request: LocalAuthenticatedRequest,
    @Query("afterCreatedAt") afterCreatedAtRaw: string | undefined,
    @Query("afterConversationId") afterConversationIdRaw: string | undefined,
    @Query("limit") limitRaw: string | undefined,
  ) {
    const afterCreatedAt = afterCreatedAtRaw ?? null;
    const afterConversationId = afterConversationIdRaw ?? null;
    const limit = limitRaw === undefined ? 500 : Number(limitRaw);
    if (
      (afterCreatedAt === null) !== (afterConversationId === null) ||
      (afterCreatedAt !== null &&
        (!afterCreatedAt.trim() ||
          !Number.isFinite(Date.parse(afterCreatedAt)))) ||
      (afterConversationId !== null && !UUID_REGEX.test(afterConversationId)) ||
      (limitRaw !== undefined && !/^\d{1,3}$/u.test(limitRaw)) ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 500
    ) {
      throw new BadRequestException("Recovery tombstone cursor is invalid.");
    }
    const rows = await this.conversations.listRecoveryTombstonePage(
      this.principal(request).ownerId,
      afterCreatedAt,
      afterConversationId,
      limit,
    );
    return Rev4RecoveryTombstonePageSchema.parse(
      rows.map(({ tombstoneId, conversationId, createdAt, appliedAt }) => ({
        tombstoneId,
        conversationId,
        createdAt,
        appliedAt,
      })),
    );
  }

  @Post("recovery/tombstones/:conversationId/release")
  releaseRecoveryTombstone(
    @Param("conversationId") conversationId: string,
    @Body() body: unknown,
    @Req() request: LocalAuthenticatedRequest,
  ) {
    this.assertUuid(conversationId, "Conversation ID");
    const parsed = Rev4RecoveryTombstoneReleaseRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(
        "Confirm deletion or rotation of every older recovery backup before release.",
      );
    }
    return this.conversations.releaseRecoveryTombstone(
      this.principal(request).ownerId,
      conversationId,
      true,
    );
  }

  @Post("recovery/tombstones/replay")
  replayRecoveryTombstones(@Req() request: LocalAuthenticatedRequest) {
    return this.conversations.replayRecoveryTombstones(
      this.principal(request).ownerId,
    );
  }

  @Delete(":id")
  async deleteConversation(
    @Param("id") conversationId: string,
    @Req() request: LocalAuthenticatedRequest,
  ) {
    this.assertUuid(conversationId, "Conversation ID");
    const ownerId = this.principal(request).ownerId;
    const result = await this.conversations.deleteConversation(
      ownerId,
      conversationId,
    );
    this.audioCache.deleteConversation(ownerId, conversationId);
    return result;
  }

  @Get(":id/messages")
  listMessages(
    @Param("id") conversationId: string,
    @Req() request: LocalAuthenticatedRequest,
  ) {
    this.assertUuid(conversationId, "Conversation ID");
    return this.conversations.listMessages(
      this.principal(request).ownerId,
      conversationId,
    );
  }

  @Get(":id/active-run")
  @Header("Cache-Control", "no-store")
  activeRun(
    @Param("id") conversationId: string,
    @Req() request: LocalAuthenticatedRequest,
  ) {
    this.assertUuid(conversationId, "Conversation ID");
    return Rev4ConversationActiveRunResponseSchema.parse({
      activeRun: this.conversations.getActiveRun(
        this.principal(request).ownerId,
        conversationId,
      ),
    });
  }

  @Post(":id/messages")
  submitMessage(
    @Param("id") conversationId: string,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() body: unknown,
    @Req() request: LocalAuthenticatedRequest,
  ) {
    this.assertUuid(conversationId, "Conversation ID");
    if (!isRecord(body))
      throw new BadRequestException("Body must be an object.");
    assertOnlyKeys(body, ["text", "enableAudio", "calendarSnapshot"]);
    const calendarSnapshot =
      body.calendarSnapshot === undefined
        ? undefined
        : DeviceCalendarSnapshotSchema.safeParse(body.calendarSnapshot);
    if (calendarSnapshot && !calendarSnapshot.success)
      throw new BadRequestException("Calendar snapshot is invalid.");
    if (typeof body.text !== "string") {
      throw new BadRequestException("Message text is required.");
    }
    if (
      body.enableAudio !== undefined &&
      typeof body.enableAudio !== "boolean"
    ) {
      throw new BadRequestException("enableAudio must be a boolean.");
    }
    if (!idempotencyKey) {
      throw new BadRequestException("Idempotency-Key header is required.");
    }
    const principal = this.principal(request);
    return this.conversations.submitMessage(
      principal,
      conversationId,
      idempotencyKey,
      body.text,
      body.enableAudio === true,
      calendarSnapshot?.success ? calendarSnapshot.data : undefined,
    );
  }

  @Get(":id/write-confirmations")
  @Header("Cache-Control", "no-store")
  listWriteConfirmations(
    @Param("id") conversationId: string,
    @Req() request: LocalAuthenticatedRequest,
  ) {
    this.assertUuid(conversationId, "Conversation ID");
    const ownerId = this.principal(request).ownerId;
    this.conversations.listMessages(ownerId, conversationId);
    if (!this.writeConfirmations) {
      return [];
    }
    return this.writeConfirmations.listByConversation(ownerId, conversationId);
  }

  @Post(":id/write-confirmations/:confirmationId/confirm")
  @HttpCode(200)
  confirmWrite(
    @Param("id") conversationId: string,
    @Param("confirmationId") confirmationId: string,
    @Body() body: unknown,
    @Req() request: LocalAuthenticatedRequest,
  ) {
    this.assertUuid(conversationId, "Conversation ID");
    this.assertUuid(confirmationId, "Confirmation ID");
    const parsed = Rev4WriteConfirmRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException("Invalid write confirmation request.");
    }
    if (!this.writeConfirmations) {
      throw new ServiceUnavailableException(
        "Write confirmation service is not configured.",
      );
    }
    const ownerId = this.principal(request).ownerId;
    return this.writeConfirmations.confirm(
      ownerId,
      conversationId,
      confirmationId,
      parsed.data.actionHash,
    );
  }

  @Post(":id/write-confirmations/:confirmationId/cancel")
  @HttpCode(200)
  cancelWrite(
    @Param("id") conversationId: string,
    @Param("confirmationId") confirmationId: string,
    @Body() body: unknown,
    @Req() request: LocalAuthenticatedRequest,
  ) {
    this.assertUuid(conversationId, "Conversation ID");
    this.assertUuid(confirmationId, "Confirmation ID");
    if (
      body !== undefined &&
      !Rev4WriteCancelRequestSchema.safeParse(body).success
    ) {
      throw new BadRequestException("Invalid write cancellation request.");
    }
    if (!this.writeConfirmations) {
      throw new ServiceUnavailableException(
        "Write confirmation service is not configured.",
      );
    }
    const ownerId = this.principal(request).ownerId;
    return this.writeConfirmations.cancel(
      ownerId,
      conversationId,
      confirmationId,
    );
  }

  private principal(request: LocalAuthenticatedRequest) {
    if (!request.rev4Principal)
      throw new BadRequestException("Session is missing.");
    return request.rev4Principal;
  }

  private assertUuid(value: string, label: string): void {
    if (!UUID_REGEX.test(value)) {
      throw new BadRequestException(`${label} must be a UUID.`);
    }
  }
}

@Controller("runs")
@UseGuards(LocalSessionGuard)
export class Rev4RunController {
  constructor(
    private readonly conversations: Rev4ConversationService,
    private readonly sessions: LocalSessionService,
  ) {}

  @Get(":id")
  @Header("Cache-Control", "no-store")
  status(
    @Param("id") runId: string,
    @Req() request: LocalAuthenticatedRequest,
  ) {
    this.assertUuid(runId);
    const run = this.conversations.getRun(this.owner(request), runId);
    return Rev4RunStatusSchema.parse({
      id: run.id,
      conversationId: run.conversationId,
      state: run.state,
      deadlineAt: run.deadlineAt,
      errorCode: run.errorCode,
      createdAt: run.createdAt,
      updatedAt: run.updatedAt,
      terminalAt: run.terminalAt,
    });
  }

  @Get(":id/events/batch")
  @Header("Cache-Control", "no-store")
  async eventBatch(
    @Param("id") runId: string,
    @Query("afterSequence") afterSequenceRaw: string | undefined,
    @Req() request: LocalAuthenticatedRequest,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    this.assertUuid(runId);
    const afterSequence =
      afterSequenceRaw === undefined ? 0 : Number(afterSequenceRaw);
    if (
      (afterSequenceRaw !== undefined &&
        !/^\d{1,10}$/u.test(afterSequenceRaw)) ||
      !Number.isSafeInteger(afterSequence) ||
      afterSequence < 0
    ) {
      throw new BadRequestException(
        "afterSequence must be a non-negative sequence number.",
      );
    }

    const ownerId = this.owner(request);
    let run = this.conversations.getRun(ownerId, runId);
    let rows = this.conversations.listEvents(
      ownerId,
      runId,
      afterSequence,
      REV4_RELAY_EVENT_BATCH_MAX_ITEMS + 1,
    );
    if (
      rows.length === 0 &&
      (run.state === "accepted" || run.state === "running")
    ) {
      const waitController = new AbortController();
      const abortWhenClosed = (): void => waitController.abort();
      response?.once("close", abortWhenClosed);
      if (response?.destroyed) waitController.abort();
      try {
        ({ run, rows } = await this.conversations.waitForEventBatch(
          ownerId,
          runId,
          afterSequence,
          REV4_RELAY_EVENT_BATCH_MAX_ITEMS + 1,
          { waitMs: RELAY_EVENT_BATCH_WAIT_MS, signal: waitController.signal },
        ));
      } finally {
        response?.off("close", abortWhenClosed);
      }
    }
    const items = rows.slice(0, REV4_RELAY_EVENT_BATCH_MAX_ITEMS);
    const makeBatch = () =>
      Rev4RunEventBatchSchema.parse({
        runId,
        afterSequence,
        nextSequence: items.at(-1)?.sequence ?? afterSequence,
        hasMore: rows.length > items.length,
        runTerminal: ["completed", "failed", "cancelled"].includes(run.state),
        items,
      });

    while (true) {
      if (rows.length > 0 && items.length === 0) {
        throw new PayloadTooLargeException(
          "A run event exceeds the bounded relay event batch size.",
        );
      }
      const batch = makeBatch();
      if (
        Buffer.byteLength(JSON.stringify(batch), "utf8") <=
        RELAY_EVENT_BATCH_MAX_BYTES
      ) {
        return batch;
      }
      if (items.length <= 1) {
        throw new PayloadTooLargeException(
          "A run event exceeds the bounded relay event batch size.",
        );
      }
      items.pop();
    }
  }

  @Get(":id/events")
  async events(
    @Param("id") runId: string,
    @Headers("last-event-id") lastEventId: string | undefined,
    @Req() request: LocalAuthenticatedRequest,
    @Res() response: ServerResponse,
  ): Promise<void> {
    this.assertUuid(runId);
    const ownerId = this.owner(request);
    let cursor = 0;
    if (lastEventId !== undefined) {
      if (!/^\d{1,10}$/.test(lastEventId)) {
        throw new BadRequestException(
          "Last-Event-ID must be a sequence number.",
        );
      }
      cursor = Number(lastEventId);
    }
    const sessionToken = bearerToken(request);
    const principal = request.rev4Principal;
    if (!sessionToken || !principal) {
      throw new BadRequestException(
        "Authenticated device session is required.",
      );
    }

    response.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    response.write("retry: 1500\n\n");

    let lastHeartbeat = Date.now();
    let lastSessionCheck = Date.now();
    const deadline = Date.now() + 30 * 60 * 1000;
    try {
      while (!response.destroyed && Date.now() < deadline) {
        if (Date.now() - lastSessionCheck >= SESSION_RECHECK_MS) {
          if (
            !(await this.isSessionCurrent(request, sessionToken, principal))
          ) {
            break;
          }
          lastSessionCheck = Date.now();
        }
        const run = this.conversations.getRun(ownerId, runId);
        const events = this.conversations.listEvents(ownerId, runId, cursor);
        for (const entry of events) {
          if (response.destroyed) break;
          response.write(
            `id: ${entry.sequence}\nevent: core\ndata: ${JSON.stringify(entry.event)}\n\n`,
          );
          cursor = entry.sequence;
        }
        if (
          ["completed", "failed", "cancelled"].includes(run.state) &&
          events.length === 0
        ) {
          break;
        }
        if (Date.now() - lastHeartbeat > 15_000 && !response.destroyed) {
          response.write(": keep-alive\n\n");
          lastHeartbeat = Date.now();
        }
        await delay(350);
      }
    } finally {
      if (!response.destroyed) response.end();
    }
  }

  @Post(":id/cancel")
  async cancel(
    @Param("id") runId: string,
    @Req() request: LocalAuthenticatedRequest,
  ) {
    this.assertUuid(runId);
    return this.conversations.cancelRun(this.owner(request), runId);
  }

  private owner(request: LocalAuthenticatedRequest): string {
    if (!request.rev4Principal)
      throw new BadRequestException("Session is missing.");
    return request.rev4Principal.ownerId;
  }

  private async isSessionCurrent(
    _request: LocalAuthenticatedRequest,
    token: string,
    principal: NonNullable<LocalAuthenticatedRequest["rev4Principal"]>,
  ): Promise<boolean> {
    const currentSession = this.sessions.validateAccessToken(token);
    return (
      _request.rev4Authentication === "device-session" &&
      currentSession?.sessionId === principal.sessionId &&
      currentSession.ownerId === principal.ownerId &&
      currentSession.deviceId === principal.deviceId
    );
  }

  private assertUuid(value: string): void {
    if (!UUID_REGEX.test(value)) {
      throw new BadRequestException("Run ID must be a UUID.");
    }
  }
}
