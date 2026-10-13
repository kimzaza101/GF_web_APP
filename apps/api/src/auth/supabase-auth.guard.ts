import {
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";

import {
  SupabaseRequestAuthenticator,
  type ApiRequest,
} from "./supabase-request-authenticator.js";

@Injectable()
export class SupabaseAuthGuard implements CanActivate {
  constructor(private readonly authenticator: SupabaseRequestAuthenticator) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const backend = process.env["SYSTEM_DATA_BACKEND"]?.trim().toLowerCase();
    if (backend && backend !== "local" && backend !== "supabase") {
      throw new ServiceUnavailableException(
        "SYSTEM_DATA_BACKEND must be local or supabase.",
      );
    }
    if (backend !== "supabase") {
      throw new NotFoundException(
        "Supabase-backed business routes are disabled in local mode.",
      );
    }

    const request = context.switchToHttp().getRequest<ApiRequest>();
    const authenticated = await this.authenticator.authenticate(
      request.headers["authorization"],
    );
    request.authUser = authenticated.user;
    request.supabase = authenticated.supabase;
    return true;
  }
}
