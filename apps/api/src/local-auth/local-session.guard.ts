import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import {
  LocalSessionService,
  type LocalSessionPrincipal,
} from "./local-session.service.js";

export type LocalAuthenticatedRequest = IncomingMessage & {
  rev4Principal?: LocalSessionPrincipal;
  rev4Authentication?: "device-session";
};

export function bearerToken(request: IncomingMessage): string | null {
  const authorization = request.headers.authorization;
  if (typeof authorization !== "string") return null;
  const match = /^Bearer ([A-Za-z0-9_.-]{40,16384})$/.exec(authorization);
  return match?.[1] ?? null;
}

@Injectable()
export class LocalSessionGuard implements CanActivate {
  constructor(private readonly sessions: LocalSessionService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<LocalAuthenticatedRequest>();
    const token = bearerToken(request);
    const principal = token ? this.sessions.validateAccessToken(token) : null;

    if (principal) request.rev4Authentication = "device-session";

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
    request.rev4Principal = principal;
    return true;
  }
}
