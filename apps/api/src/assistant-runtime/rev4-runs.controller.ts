import {
  BadRequestException,
  Body,
  Controller,
  Param,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Rev4RunsService, type ClientRunPayload } from "./rev4-runs.service.js";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Controller("runs")
export class Rev4RunsController {
  constructor(private readonly runsService: Rev4RunsService) {}

  @Post()
  async createRun(
    @Body() body: ClientRunPayload,
    @Req() req: IncomingMessage,
    @Res() res: ServerResponse,
  ): Promise<void> {
    if (!body || typeof body !== "object") {
      throw new BadRequestException("Request body must be an object.");
    }

    if (!body.conversationId || !UUID_REGEX.test(body.conversationId)) {
      throw new BadRequestException(
        "Field 'conversationId' must be a valid UUID.",
      );
    }

    if (
      !body.input ||
      typeof body.input.text !== "string" ||
      !body.input.text.trim()
    ) {
      throw new BadRequestException(
        "Field 'input.text' must be a non-empty string.",
      );
    }

    // Default single-owner local user if not authenticated via JWT
    const ownerId = "10000000-0000-4000-8000-000000000001";
    const deviceId = "dev_local_primary";

    const abortController = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) abortController.abort();
    });

    res.writeHead(200, {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });

    const onEvent = (event: Record<string, unknown>) => {
      if (!res.writableEnded && !res.destroyed) {
        res.write(JSON.stringify(event) + "\n");
      }
    };

    try {
      await this.runsService.executeRun(
        body,
        ownerId,
        deviceId,
        onEvent,
        abortController.signal,
      );
    } catch (error: unknown) {
      if (!res.writableEnded && !res.destroyed) {
        res.write(
          JSON.stringify({
            contractVersion: "r4-ipc/0.1",
            type: "run.error",
            data: {
              code: "SERVICE_UNAVAILABLE",
              message:
                error instanceof Error
                  ? error.message
                  : "Run execution failed.",
            },
          }) + "\n",
        );
      }
    } finally {
      if (!res.writableEnded && !res.destroyed) {
        res.end();
      }
    }
  }

  @Post(":id/cancel")
  async cancelRun(@Param("id") id: string): Promise<Record<string, unknown>> {
    if (!UUID_REGEX.test(id)) {
      throw new BadRequestException("Run ID must be a valid UUID.");
    }
    return await this.runsService.cancelRun(id);
  }
}
