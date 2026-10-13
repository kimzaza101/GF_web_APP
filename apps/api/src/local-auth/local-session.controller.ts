import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpException,
  HttpStatus,
  NotFoundException,
  Optional,
  Param,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { SupabaseRequestAuthenticator } from "../auth/supabase-request-authenticator.js";
import {
  bearerToken,
  LocalSessionGuard,
  type LocalAuthenticatedRequest,
} from "./local-session.guard.js";
import {
  LocalSessionService,
  type SessionInfo,
} from "./local-session.service.js";
import { Rev4ConversationService } from "../assistant-runtime/rev4-conversation.service.js";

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

@Controller("device-sessions")
export class LocalSessionController {
  constructor(
    private readonly sessions: LocalSessionService,
    private readonly conversations: Rev4ConversationService,
    @Optional() private readonly supabaseAuth?: SupabaseRequestAuthenticator,
  ) {}

  @Post("pair")
  async pairDevice(
    @Body() body: unknown,
    @Req() request: IncomingMessage,
  ): Promise<SessionInfo> {
    if (!isRecord(body))
      throw new BadRequestException("Body must be an object.");
    assertOnlyKeys(body, ["code", "deviceId"]);
    if (
      typeof body.code !== "string" ||
      !/^\d{6}$/.test(body.code) ||
      typeof body.deviceId !== "string" ||
      !UUID_REGEX.test(body.deviceId)
    ) {
      throw new BadRequestException(
        "A pairing code and UUID deviceId are required.",
      );
    }
    let authenticatedOwnerId: string | undefined;
    if (request.headers.authorization !== undefined) {
      const token = bearerToken(request);
      if (!token) throw new UnauthorizedException();
      const localPrincipal = this.sessions.validateAccessToken(token);
      if (localPrincipal) {
        authenticatedOwnerId = localPrincipal.ownerId;
      } else {
        if (!this.supabaseAuth) throw new UnauthorizedException();
        const { user } = await this.supabaseAuth.authenticate(
          request.headers.authorization,
        );
        authenticatedOwnerId = user.id;
      }
    }
    const session = this.sessions.redeemPairingCode(
      body.code,
      body.deviceId,
      request.socket.remoteAddress ?? "unknown-source",
      authenticatedOwnerId,
    );
    if (!session) {
      throw new UnauthorizedException(
        "Pairing code is invalid or unavailable.",
      );
    }
    return session;
  }

  @Post("pairing-code")
  async issuePairingCode(
    @Body() body: unknown,
    @Req() request: IncomingMessage,
  ): Promise<{
    code: string;
    expiresAt: string;
  }> {
    if (!isRecord(body))
      throw new BadRequestException("Body must be an object.");
    assertOnlyKeys(body, []);
    const token = bearerToken(request);
    if (!token) throw new UnauthorizedException();
    const devicePrincipal = this.sessions.validateAccessToken(token);
    let ownerId = devicePrincipal?.ownerId;
    if (!ownerId) {
      if (!this.supabaseAuth) throw new UnauthorizedException();
      const { user } = await this.supabaseAuth.authenticate(
        request.headers.authorization,
      );
      ownerId = user.id;
    }
    if (!UUID_REGEX.test(ownerId)) throw new UnauthorizedException();
    const boundOwnerId = this.sessions.getBoundOwnerId();
    if (boundOwnerId && boundOwnerId !== ownerId.toLowerCase()) {
      throw new UnauthorizedException(
        "This local system is bound to another owner.",
      );
    }
    if (!this.sessions.bindOwner(ownerId)) {
      throw new ForbiddenException(
        "The local system is already bound to another owner.",
      );
    }
    let code: string;
    try {
      code = this.sessions.createPairingCode(
        ownerId,
        request.socket.remoteAddress ?? "unknown-source",
      );
    } catch (error) {
      if (error instanceof Error && error.message === "PAIRING_RATE_LIMITED") {
        throw new HttpException(
          "Too many pairing requests. Try again later.",
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      throw error;
    }
    return {
      code,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    };
  }

  @Post("refresh")
  async refresh(@Body() body: unknown): Promise<SessionInfo> {
    if (!isRecord(body))
      throw new BadRequestException("Body must be an object.");
    assertOnlyKeys(body, ["refreshToken"]);
    if (typeof body.refreshToken !== "string") {
      throw new BadRequestException("refreshToken is required.");
    }
    const previousSessionId = this.sessions.sessionIdForRefreshToken(
      body.refreshToken,
    );
    const session = this.sessions.rotateRefreshToken(body.refreshToken);
    if (!session) {
      if (previousSessionId) {
        await this.conversations.cancelRunsForSession(previousSessionId);
      }
      throw new UnauthorizedException("Refresh token is invalid or revoked.");
    }
    return session;
  }

  @Post("revoke")
  @UseGuards(LocalSessionGuard)
  async revoke(
    @Req() request: LocalAuthenticatedRequest,
  ): Promise<{ revoked: boolean }> {
    const token = bearerToken(request);
    if (!token) throw new UnauthorizedException();
    const revoked = this.sessions.revokeAccessToken(token);
    if (revoked && request.rev4Principal) {
      await this.conversations.cancelRunsForSession(
        request.rev4Principal.sessionId,
      );
    }
    return { revoked };
  }

  @Post("revoke-device")
  @UseGuards(LocalSessionGuard)
  async revokeDevice(@Req() request: LocalAuthenticatedRequest): Promise<{
    revokedSessions: number;
  }> {
    const principal = request.rev4Principal;
    if (!principal) throw new UnauthorizedException();
    const sessionIds = this.sessions.revokeDeviceSessions(
      principal.ownerId,
      principal.deviceId,
    );
    for (const sessionId of sessionIds) {
      await this.conversations.cancelRunsForSession(sessionId);
    }
    return {
      revokedSessions: sessionIds.length,
    };
  }

  @Get()
  @UseGuards(LocalSessionGuard)
  listActiveSessions(@Req() request: LocalAuthenticatedRequest) {
    const principal = request.rev4Principal;
    if (!principal) throw new UnauthorizedException();
    return this.sessions.listActiveSessions(
      principal.ownerId,
      principal.sessionId,
    );
  }

  @Post(":sessionId/revoke")
  @UseGuards(LocalSessionGuard)
  async revokeOtherSession(
    @Param("sessionId") sessionId: string,
    @Req() request: LocalAuthenticatedRequest,
  ): Promise<{ revoked: true }> {
    const principal = request.rev4Principal;
    if (!principal) throw new UnauthorizedException();
    if (!UUID_REGEX.test(sessionId)) {
      throw new BadRequestException("Session ID must be a UUID.");
    }
    const revoked = this.sessions.revokeOtherSession(
      principal.ownerId,
      principal.sessionId,
      sessionId,
    );
    if (!revoked)
      throw new NotFoundException("Active device session not found.");
    await this.conversations.cancelRunsForSession(sessionId);
    return { revoked: true };
  }
}
