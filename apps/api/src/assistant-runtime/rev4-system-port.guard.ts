import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";

@Injectable()
export class Rev4SystemPortGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const expectedToken = process.env["SYSTEM_INTERNAL_TOKEN"];
    if (!expectedToken) {
      throw new ServiceUnavailableException(
        "SystemPort internal authentication is not configured.",
      );
    }
    if (Buffer.byteLength(expectedToken, "utf8") < 32) {
      throw new ServiceUnavailableException(
        "SystemPort internal authentication requires at least 32 token bytes.",
      );
    }

    const request = context.switchToHttp().getRequest<IncomingMessage>();
    const authorization = request.headers.authorization;
    const match =
      typeof authorization === "string"
        ? /^Bearer ([\x21-\x7e]+)$/.exec(authorization)
        : null;
    if (!match) {
      throw new UnauthorizedException(
        "A valid SystemPort bearer token is required.",
      );
    }

    const supplied = Buffer.from(match[1], "utf8");
    const expected = Buffer.from(expectedToken, "utf8");
    if (
      supplied.length !== expected.length ||
      !timingSafeEqual(supplied, expected)
    ) {
      throw new UnauthorizedException(
        "A valid SystemPort bearer token is required.",
      );
    }

    return true;
  }
}
