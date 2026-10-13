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
import { randomUUID } from "node:crypto";
import { Rev4CoreEventSchema } from "@secretary/contracts";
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
    const deviceId = "10000000-0000-4000-8000-000000000002";
    const runId = randomUUID();
    const requestId = randomUUID();
    const messageId = randomUUID();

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

    const emittedEvents: Array<Record<string, unknown>> = [];
    const onEvent = (event: Record<string, unknown>) => {
      emittedEvents.push(event);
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
        { runId, requestId, messageId },
      );
    } catch {
      if (!res.writableEnded && !res.destroyed) {
        const hasFinal = emittedEvents.some(
          (event) => event.type === "text.final",
        );
        const hasState = (event: Record<string, unknown>, state: string) =>
          event.type === "run.state" &&
          typeof event.data === "object" &&
          event.data !== null &&
          "state" in event.data &&
          event.data.state === state;
        const hasTerminal = emittedEvents.some(
          (event) =>
            hasState(event, "completed") ||
            hasState(event, "failed") ||
            hasState(event, "cancelled"),
        );
        if (!hasFinal && !hasTerminal) {
          let sequence = Number(emittedEvents.at(-1)?.seq || 0) + 1;
          const emitFallback = (
            type: "run.state" | "run.error",
            data: Record<string, unknown>,
          ): void => {
            const event = Rev4CoreEventSchema.parse({
              contractVersion: "r4-ipc/0.2",
              runId,
              epoch: 1,
              seq: sequence++,
              timestamp: new Date().toISOString(),
              type,
              data,
            }) as unknown as Record<string, unknown>;
            emittedEvents.push(event);
            res.write(JSON.stringify(event) + "\n");
          };
          const hasAccepted = emittedEvents.some((event) =>
            hasState(event, "accepted"),
          );
          const hasRunning = emittedEvents.some((event) =>
            hasState(event, "running"),
          );
          if (!hasAccepted) emitFallback("run.state", { state: "accepted" });
          if (!hasRunning) emitFallback("run.state", { state: "running" });
          if (!emittedEvents.some((event) => event.type === "run.error")) {
            emitFallback("run.error", {
              code: "MODEL_UNAVAILABLE",
              retryable: true,
            });
          }
          emitFallback("run.state", { state: "failed" });
        }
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
