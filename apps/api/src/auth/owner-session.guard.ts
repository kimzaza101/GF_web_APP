import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";

import { PostgresDatabase } from "../local-data/postgres-database.js";
import {
  extractBearerToken,
  SupabaseRequestAuthenticator,
} from "./supabase-request-authenticator.js";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface OwnerSessionPrincipal {
  sessionId: string;
  userId: string;
  ownerId: string;
  /** The Supabase session ID: one sign-in is one device. */
  deviceId: string;
}

export type OwnerAuthenticatedRequest = IncomingMessage & {
  rev4Principal?: OwnerSessionPrincipal;
  rev4Authentication?: "owner-session";
};

export function bearerToken(request: IncomingMessage): string | null {
  try {
    return extractBearerToken(request.headers.authorization);
  } catch {
    return null;
  }
}

/** The single owner allowed to use this System, from OWNER_USER_ID. */
export function configuredOwnerId(): string {
  const ownerId = process.env.OWNER_USER_ID?.trim().toLowerCase();
  if (!ownerId || !UUID_REGEX.test(ownerId)) {
    throw new ServiceUnavailableException(
      "OWNER_USER_ID must be set to the owner's Supabase user ID.",
    );
  }
  return ownerId;
}

function jwtSessionId(token: string): string | null {
  try {
    const payload: unknown = JSON.parse(
      Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8"),
    );
    const sessionId =
      payload && typeof payload === "object" && "session_id" in payload
        ? payload.session_id
        : null;
    return typeof sessionId === "string" && UUID_REGEX.test(sessionId)
      ? sessionId.toLowerCase()
      : null;
  } catch {
    return null;
  }
}

@Injectable()
export class OwnerSessionService {
  /** True while the Supabase Auth session exists and has not expired. */
  async isSessionActive(
    sessionId: string,
    ownerId: string,
    deviceId: string,
  ): Promise<boolean> {
    if (
      sessionId !== deviceId ||
      !UUID_REGEX.test(sessionId) ||
      !UUID_REGEX.test(ownerId)
    ) {
      return false;
    }
    const row = await PostgresDatabase.getInstance().get(
      `SELECT 1 AS active FROM auth.sessions
       WHERE id = ?::uuid AND user_id = ?::uuid
         AND (not_after IS NULL OR not_after > now())`,
      [sessionId, ownerId],
    );
    return Boolean(row);
  }
}

@Injectable()
export class OwnerSessionGuard implements CanActivate {
  constructor(
    private readonly authenticator: SupabaseRequestAuthenticator,
    private readonly sessions: OwnerSessionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<OwnerAuthenticatedRequest>();
    const ownerId = configuredOwnerId();
    const { user } = await this.authenticator.authenticate(
      request.headers.authorization,
    );
    if (user.id.toLowerCase() !== ownerId) {
      throw new UnauthorizedException("This System belongs to another owner.");
    }
    const sessionId = jwtSessionId(bearerToken(request) ?? "");
    if (
      !sessionId ||
      !(await this.sessions.isSessionActive(sessionId, ownerId, sessionId))
    ) {
      throw new UnauthorizedException("The sign-in session has ended.");
    }
    request.rev4Authentication = "owner-session";
    request.rev4Principal = {
      sessionId,
      userId: ownerId,
      ownerId,
      deviceId: sessionId,
    };
    return true;
  }
}
