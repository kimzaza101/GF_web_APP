import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import type { IncomingMessage, ServerResponse } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import {
  LocalSessionGuard,
  type LocalAuthenticatedRequest,
} from "../local-auth/local-session.guard.js";
import { LocalSessionService } from "../local-auth/local-session.service.js";
import { Rev4ConversationService } from "./rev4-conversation.service.js";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  constructor(private readonly conversations: Rev4ConversationService) {}

  @Post()
  createConversation(
    @Req() request: LocalAuthenticatedRequest,
    @Body() body: unknown,
  ) {
    if (!isRecord(body)) throw new BadRequestException("Body must be an object.");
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

  @Post(":id/messages")
  submitMessage(
    @Param("id") conversationId: string,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body() body: unknown,
    @Req() request: LocalAuthenticatedRequest,
  ) {
    this.assertUuid(conversationId, "Conversation ID");
    if (!isRecord(body)) throw new BadRequestException("Body must be an object.");
    assertOnlyKeys(body, ["text"]);
    if (typeof body.text !== "string") {
      throw new BadRequestException("Message text is required.");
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
    );
  }

  private principal(request: LocalAuthenticatedRequest) {
    if (!request.rev4Principal) throw new BadRequestException("Session is missing.");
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
  status(
    @Param("id") runId: string,
    @Req() request: LocalAuthenticatedRequest,
  ) {
    this.assertUuid(runId);
    const run = this.conversations.getRun(this.owner(request), runId);
    return {
      id: run.id,
      conversationId: run.conversationId,
      state: run.state,
      deadlineAt: run.deadlineAt,
      errorCode: run.errorCode,
      createdAt: run.createdAt,
      updatedAt: run.updatedAt,
      terminalAt: run.terminalAt,
    };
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
        throw new BadRequestException("Last-Event-ID must be a sequence number.");
      }
      cursor = Number(lastEventId);
    }
    const sessionToken = this.readBearer(request);
    const principal = request.rev4Principal;
    if (!sessionToken || !principal) {
      throw new BadRequestException("Authenticated device session is required.");
    }

    response.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    response.write("retry: 1500\n\n");

    let lastHeartbeat = Date.now();
    const deadline = Date.now() + 30 * 60 * 1000;
    try {
      while (!response.destroyed && Date.now() < deadline) {
        const currentSession = this.sessions.validateAccessToken(sessionToken);
        if (!currentSession || currentSession.sessionId !== principal.sessionId) {
          break;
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
    if (!request.rev4Principal) throw new BadRequestException("Session is missing.");
    return request.rev4Principal.ownerId;
  }

  private readBearer(request: IncomingMessage): string | null {
    const authorization = request.headers.authorization;
    if (typeof authorization !== "string") return null;
    return /^Bearer ([A-Za-z0-9_-]{40,128})$/.exec(authorization)?.[1] ?? null;
  }

  private assertUuid(value: string): void {
    if (!UUID_REGEX.test(value)) {
      throw new BadRequestException("Run ID must be a UUID.");
    }
  }
}
