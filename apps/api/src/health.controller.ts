import { Controller, Get, ServiceUnavailableException } from "@nestjs/common";
import {
  ApiHealthResponseSchema,
  ApiReadinessResponseSchema,
  type ApiHealthResponse,
  type ApiReadinessResponse,
} from "@secretary/contracts";
import { PostgresDatabase } from "./local-data/postgres-database.js";

@Controller()
export class HealthController {
  @Get("health")
  health(): ApiHealthResponse {
    return ApiHealthResponseSchema.parse({
      status: "ok",
      service: "api",
      timestamp: new Date().toISOString(),
    });
  }

  @Get("ready")
  async ready(): Promise<ApiReadinessResponse> {
    try {
      const probe =
        await PostgresDatabase.getInstance().get("SELECT 1 AS ready");
      if (probe?.ready !== 1) throw new Error("Database probe failed.");
    } catch {
      throw new ServiceUnavailableException("Database is unavailable.");
    }

    return ApiReadinessResponseSchema.parse({
      status: "ready",
      service: "api",
      checks: { localDatabase: "ok" },
      timestamp: new Date().toISOString(),
    });
  }
}
