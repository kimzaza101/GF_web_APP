import {
  Controller,
  Headers,
  HttpCode,
  NotFoundException,
  Post,
  UnauthorizedException,
} from "@nestjs/common";
import { createHash, timingSafeEqual } from "node:crypto";
import { Rev4RetentionService } from "./assistant-runtime/rev4-retention.service.js";

/** Scheduled retention trigger for hosts where in-process timers stop while asleep. */
@Controller("internal")
export class MaintenanceController {
  constructor(private readonly retention: Rev4RetentionService) {}

  @Post("maintenance")
  @HttpCode(200)
  async run(@Headers("authorization") authorization: string | undefined) {
    const expectedToken = process.env["MAINTENANCE_TOKEN"];
    if (!expectedToken || Buffer.byteLength(expectedToken, "utf8") < 32) {
      throw new NotFoundException();
    }
    const match =
      typeof authorization === "string"
        ? /^Bearer ([\x21-\x7e]+)$/.exec(authorization)
        : null;
    // Hash both sides so the comparison is constant-time regardless of length.
    if (!match || !timingSafeEqual(digest(match[1]), digest(expectedToken))) {
      throw new UnauthorizedException(
        "A valid maintenance bearer token is required.",
      );
    }
    return this.retention.runCleanup();
  }
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}
