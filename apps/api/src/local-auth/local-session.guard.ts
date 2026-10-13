import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { IncomingMessage } from "node:http";
import {
  LocalSessionService,
  type LocalSessionPrincipal,
} from "./local-session.service.js";
import { SupabaseRequestAuthenticator } from "../auth/supabase-request-authenticator.js";

export type LocalAuthenticatedRequest = IncomingMessage & {
  rev4Principal?: LocalSessionPrincipal;
  rev4Authentication?: "device-session" | "supabase";
};

export const ALLOW_INITIAL_OWNER_BINDING = "rev4:allow-initial-owner-binding";

export function bearerToken(request: IncomingMessage): string | null {
  const authorization = request.headers.authorization;
  if (typeof authorization !== "string") return null;
  const match = /^Bearer ([A-Za-z0-9_.-]{40,16384})$/.exec(authorization);
  return match?.[1] ?? null;
}

@Injectable()
export class LocalSessionGuard implements CanActivate {
  constructor(
    private readonly sessions: LocalSessionService,
    @Optional() private readonly supabaseAuth?: SupabaseRequestAuthenticator,
    private readonly reflector?: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<LocalAuthenticatedRequest>();
    const token = bearerToken(request);
    let principal = token ? this.sessions.validateAccessToken(token) : null;

    if (principal) request.rev4Authentication = "device-session";

    if (!principal && token && this.supabaseAuth) {
      try {
        const { user } = await this.supabaseAuth.authenticate(
          request.headers.authorization,
        );
        if (user?.id) {
          principal = {
            ownerId: user.id,
            userId: user.id,
            deviceId: "00000000-0000-4000-8000-000000000001",
            sessionId: `supa-${user.id}`,
          };
          request.rev4Authentication = "supabase";
        }
      } catch (error) {
        if (error instanceof ServiceUnavailableException) throw error;
        // Invalid or expired Supabase credentials fail closed as unauthorized.
      }
    }

    if (!principal) {
      throw new UnauthorizedException("A valid device session is required.");
    }

    const boundOwnerId = this.sessions.getBoundOwnerId();
    if (
      boundOwnerId &&
      boundOwnerId.toLowerCase() !== principal.ownerId.toLowerCase()
    ) {
      throw new UnauthorizedException(
        "This local system is bound to another owner.",
      );
    }
    if (request.rev4Authentication === "supabase" && !boundOwnerId) {
      const handler = context.getHandler();
      const controller = context.getClass();
      const allowsInitialBinding = this.reflector?.getAllAndOverride<boolean>(
        ALLOW_INITIAL_OWNER_BINDING,
        [handler, controller],
      );
      if (!allowsInitialBinding) {
        throw new UnauthorizedException(
          "Pair this owner account with the local system first.",
        );
      }
    }
    request.rev4Principal = principal;
    return true;
  }
}
