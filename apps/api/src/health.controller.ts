import { Controller, Get, ServiceUnavailableException } from "@nestjs/common";
import {
  ApiHealthResponseSchema,
  ApiReadinessResponseSchema,
  type ApiHealthResponse,
  type ApiReadinessResponse,
} from "@secretary/contracts";
import { LocalDatabase } from "./local-data/database.js";

@Controller()
export class HealthController {
  constructor(private readonly localDatabase: LocalDatabase) {}

  @Get("health")
  health(): ApiHealthResponse {
    return ApiHealthResponseSchema.parse({
      status: "ok",
      service: "api",
      timestamp: new Date().toISOString(),
    });
  }

  @Get("ready")
  ready(): ApiReadinessResponse {
    try {
      const probe = this.localDatabase.db.prepare("SELECT 1 AS ready").get() as
        { ready?: unknown } | undefined;
      if (probe?.ready !== 1) throw new Error("Database probe failed.");
    } catch {
      throw new ServiceUnavailableException("Local database is unavailable.");
    }

    return ApiReadinessResponseSchema.parse({
      status: "ready",
      service: "api",
      checks: { localDatabase: "ok" },
      timestamp: new Date().toISOString(),
    });
  }
}
