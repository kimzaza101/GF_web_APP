import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Headers,
  Post,
  Req,
  ServiceUnavailableException,
} from "@nestjs/common";

import {
  extractBearerToken,
  type ApiRequest,
} from "../auth/supabase-request-authenticator.js";
import {
  createServiceClient,
  readRunTokenSecret,
} from "./ai-runs.controller.js";
import { verifyAiRunToken } from "./ai-run-token.js";

@Controller("internal/ai-runs")
export class InternalAiRunsController {
  @Post("finalize")
  async finalize(
    @Req() request: ApiRequest,
    @Headers("authorization") authorization: string | undefined,
    @Body() body: unknown,
  ): Promise<unknown> {
    if (
      process.env["VERCEL"] !== "1" &&
      !isLoopback(request.socket?.remoteAddress)
    ) {
      throw new ForbiddenException(
        "AI run finalization is unavailable from this runtime.",
      );
    }
    const token = extractBearerToken(authorization);
    const claims = verifyAiRunToken(token, readRunTokenSecret());
    if (!claims)
      throw new ForbiddenException("AI run capability is invalid or expired.");
    const value = asObject(body);
    if (
      !value ||
      value["run_id"] !== claims.run_id ||
      value["request_id"] !== claims.request_id
    ) {
      throw new BadRequestException(
        "AI run finalization identity does not match its capability.",
      );
    }
    const status = value["status"];
    if (status !== "succeeded" && status !== "failed") {
      throw new BadRequestException("Invalid AI run final status.");
    }
    if (status === "succeeded" && claims.allowed_tools.length > 0) {
      throw new ForbiddenException(
        "This finalizer only accepts read-only smoke runs.",
      );
    }
    const result = status === "succeeded" ? value["result"] : null;
    const errorCode = status === "failed" ? value["error_code"] : null;
    if (
      status === "succeeded" &&
      (!result || typeof result !== "object" || Array.isArray(result))
    ) {
      throw new BadRequestException("Invalid AI run result.");
    }
    if (
      status === "succeeded" &&
      Buffer.byteLength(JSON.stringify(result), "utf8") > 32768
    ) {
      throw new BadRequestException("AI run result is too large.");
    }
    if (status === "failed" && typeof errorCode !== "string") {
      throw new BadRequestException("AI run failure code is required.");
    }
    const attempts = Number(value["attempts"] ?? 1);
    if (!Number.isInteger(attempts) || attempts < 0 || attempts > 3) {
      throw new BadRequestException("Invalid AI run attempt count.");
    }

    const serviceClient = createServiceClient();
    const { data, error } = await serviceClient.rpc("ai_run_finalize", {
      p_run_id: claims.run_id,
      p_request_id: claims.request_id,
      p_status: status,
      p_result: result,
      p_error_code: errorCode,
      p_attempts: attempts,
    });
    if (error)
      throw new ServiceUnavailableException(
        "Could not persist the AI run receipt.",
      );
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new ServiceUnavailableException(
        "Supabase returned an invalid finalized receipt.",
      );
    }
    return data;
  }
}

function isLoopback(address: string | undefined): boolean {
  return (
    address === "127.0.0.1" ||
    address === "::1" ||
    address === "::ffff:127.0.0.1"
  );
}

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
