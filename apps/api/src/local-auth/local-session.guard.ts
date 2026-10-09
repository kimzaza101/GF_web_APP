import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Optional,
  UnauthorizedException,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import {
  LocalSessionService,
  type LocalSessionPrincipal,
} from "./local-session.service.js";
import { SupabaseRequestAuthenticator } from "../auth/supabase-request-authenticator.js";

export type LocalAuthenticatedRequest = IncomingMessage & {
  rev4Principal?: LocalSessionPrincipal;
};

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
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<LocalAuthenticatedRequest>();
    const token = bearerToken(request);
    let principal = token
      ? this.sessions.validateAccessToken(token)
      : null;

    if (!principal && token && this.supabaseAuth) {
      try {
        const { user } = await this.supabaseAuth.authenticate(request.headers.authorization);
        if (user?.id) {
          principal = {
            ownerId: user.id,
            userId: user.id,
            deviceId: "00000000-0000-4000-8000-000000000001",
            sessionId: `supa-${user.id}`,
          };
        }
      } catch {
        // Fall through to unauthorized
      }
    }

    if (!principal) {
      throw new UnauthorizedException("A valid device session is required.");
    }
    request.rev4Principal = principal;
    return true;
  }
}
