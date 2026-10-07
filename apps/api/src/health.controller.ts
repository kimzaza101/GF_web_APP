import { Controller, Get } from "@nestjs/common";
import {
  ApiHealthResponseSchema,
  type ApiHealthResponse,
} from "@secretary/contracts";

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
}
