import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";

import {
  SupabaseRequestAuthenticator,
  type ApiRequest,
} from "./supabase-request-authenticator.js";

@Injectable()
export class SupabaseAuthGuard implements CanActivate {
  // eslint-disable-next-line @angular-eslint/prefer-inject -- NestJS providers use constructor injection.
  constructor(private readonly authenticator: SupabaseRequestAuthenticator) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<ApiRequest>();
    const authenticated = await this.authenticator.authenticate(
      request.headers["authorization"],
    );
    request.authUser = authenticated.user;
    request.supabase = authenticated.supabase;
    return true;
  }
}
