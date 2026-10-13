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
  SetMetadata,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { SupabaseRequestAuthenticator } from "../auth/supabase-request-authenticator.js";
import {
  ALLOW_INITIAL_OWNER_BINDING,
  bearerToken,
  LocalSessionGuard,
  type LocalAuthenticatedRequest,
} from "./local-session.guard.js";
import {
  LocalSessionService,
  type SessionInfo,
} from "./local-session.service.js";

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
  @UseGuards(LocalSessionGuard)
  @SetMetadata(ALLOW_INITIAL_OWNER_BINDING, true)
  issuePairingCode(
    @Body() body: unknown,
    @Req() request: LocalAuthenticatedRequest,
  ): {
    code: string;
    expiresAt: string;
  } {
    if (!isRecord(body))
      throw new BadRequestException("Body must be an object.");
    assertOnlyKeys(body, []);
    const principal = request.rev4Principal;
    if (!principal) throw new UnauthorizedException();
    if (!this.sessions.bindOwner(principal.ownerId)) {
      throw new ForbiddenException(
        "The local system is already bound to another owner.",
      );
    }
    let code: string;
    try {
      code = this.sessions.createPairingCode(
        principal.ownerId,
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
  refresh(@Body() body: unknown): SessionInfo {
    if (!isRecord(body))
      throw new BadRequestException("Body must be an object.");
    assertOnlyKeys(body, ["refreshToken"]);
    if (typeof body.refreshToken !== "string") {
      throw new BadRequestException("refreshToken is required.");
    }
    const session = this.sessions.rotateRefreshToken(body.refreshToken);
    if (!session) {
      throw new UnauthorizedException("Refresh token is invalid or revoked.");
    }
    return session;
  }

  @Post("revoke")
  @UseGuards(LocalSessionGuard)
  revoke(@Req() request: LocalAuthenticatedRequest): { revoked: boolean } {
    const token = bearerToken(request);
    if (!token) throw new UnauthorizedException();
    return { revoked: this.sessions.revokeAccessToken(token) };
  }

  @Post("revoke-device")
  @UseGuards(LocalSessionGuard)
  revokeDevice(@Req() request: LocalAuthenticatedRequest): {
    revokedSessions: number;
  } {
    const principal = request.rev4Principal;
    if (!principal) throw new UnauthorizedException();
    return {
      revokedSessions: this.sessions.revokeDevice(
        principal.ownerId,
        principal.deviceId,
      ),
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
  revokeOtherSession(
    @Param("sessionId") sessionId: string,
    @Req() request: LocalAuthenticatedRequest,
  ): { revoked: true } {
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
    return { revoked: true };
  }
}
