import {
  BadRequestException,
  Body,
  Controller,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { bearerToken, LocalSessionGuard, type LocalAuthenticatedRequest } from "./local-session.guard.js";
import { LocalSessionService, type SessionInfo } from "./local-session.service.js";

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
  constructor(private readonly sessions: LocalSessionService) {}

  @Post("pair")
  pairDevice(
    @Body() body: unknown,
    @Req() request: IncomingMessage,
  ): SessionInfo {
    if (!isRecord(body)) throw new BadRequestException("Body must be an object.");
    assertOnlyKeys(body, ["code", "deviceId"]);
    if (
      typeof body.code !== "string" ||
      !/^\d{6}$/.test(body.code) ||
      typeof body.deviceId !== "string" ||
      !UUID_REGEX.test(body.deviceId)
    ) {
      throw new BadRequestException("A pairing code and UUID deviceId are required.");
    }
    const session = this.sessions.redeemPairingCode(
      body.code,
      body.deviceId,
      request.socket.remoteAddress ?? "unknown-source",
    );
    if (!session) {
      throw new UnauthorizedException("Pairing code is invalid or unavailable.");
    }
    return session;
  }

  @Post("refresh")
  refresh(@Body() body: unknown): SessionInfo {
    if (!isRecord(body)) throw new BadRequestException("Body must be an object.");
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
  revokeDevice(
    @Req() request: LocalAuthenticatedRequest,
  ): { revokedSessions: number } {
    const principal = request.rev4Principal;
    if (!principal) throw new UnauthorizedException();
    return {
      revokedSessions: this.sessions.revokeDevice(
        principal.ownerId,
        principal.deviceId,
      ),
    };
  }
}
