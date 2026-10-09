import {
  BadRequestException,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  NotFoundException,
  Param,
  Post,
  Req,
  ServiceUnavailableException,
  UseGuards,
} from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

import { SupabaseAuthGuard } from "../auth/supabase-auth.guard.js";
import type { ApiRequest } from "../auth/supabase-request-authenticator.js";
import { signAiRunToken } from "./ai-run-token.js";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const SMOKE_MESSAGE =
  "For this connectivity check, reply exactly: G07 hosted roundtrip verified.";

@Controller("ai-runs")
@UseGuards(SupabaseAuthGuard)
export class AiRunsController {
  @Post("g07-smoke")
  async enqueueG07Smoke(
    @Req() request: ApiRequest,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
  ): Promise<Record<string, unknown>> {
    if (process.env["AI_G07_SMOKE_ENABLED"] !== "true") {
      throw new NotFoundException("This AI run endpoint is not enabled.");
    }
    const user = request.authUser;
    if (!user) throw new ForbiddenException("A verified user is required.");
    if (user.app_metadata?.["ai_queue_worker"] === true) {
      throw new ForbiddenException(
        "Worker identities cannot create user AI runs.",
      );
    }
    if (
      typeof idempotencyKey !== "string" ||
      !UUID_PATTERN.test(idempotencyKey)
    ) {
      throw new BadRequestException("Idempotency-Key must be a UUID.");
    }

    const ttlSeconds = readTtlSeconds();
    const nowSeconds = Math.floor(Date.now() / 1000);
    const expiresAt = new Date((nowSeconds + ttlSeconds) * 1000).toISOString();
    const runId = randomUUID();
    const requestId = randomUUID();
    const allowedTools: string[] = [];
    const gatewayRequest = {
      request_id: requestId,
      message: SMOKE_MESSAGE,
      tools: [],
      memories: [],
      conversation_history: [],
    };
    const requestHash = createHash("sha256")
      .update(JSON.stringify({ message: SMOKE_MESSAGE, tools: allowedTools }))
      .digest("hex");
    const tokenSecret = readRunTokenSecret();
    const runToken = signAiRunToken(
      {
        iss: "gf-web-app-api",
        aud: "assistant-ai-finalize",
        run_id: runId,
        request_id: requestId,
        user_id: user.id,
        allowed_tools: allowedTools,
        iat: nowSeconds,
        exp: nowSeconds + ttlSeconds + 60,
        jti: randomUUID(),
      },
      tokenSecret,
    );

    const serviceClient = createServiceClient();
    const { data, error } = await serviceClient.rpc("ai_run_enqueue", {
      p_message: {
        version: "2",
        run_id: runId,
        request_id: requestId,
        user_id: user.id,
        allowed_tools: allowedTools,
        expires_at: expiresAt,
        run_token: runToken,
        gateway_request: gatewayRequest,
      },
      p_user_id: user.id,
      p_idempotency_key: idempotencyKey,
      p_request_hash: requestHash,
      p_expires_at: expiresAt,
    });
    if (error) {
      if (error.code === "23505") {
        throw new ConflictException(
          "Idempotency-Key was already used for a different request.",
        );
      }
      throw new ServiceUnavailableException(
        "Could not enqueue the AI request.",
      );
    }
    const receipt = asObject(data);
    if (
      !receipt ||
      typeof receipt["run_id"] !== "string" ||
      typeof receipt["status"] !== "string"
    ) {
      throw new ServiceUnavailableException(
        "Supabase returned an invalid AI run receipt.",
      );
    }
    return {
      run_id: receipt["run_id"],
      request_id: receipt["request_id"],
      status: receipt["status"],
      expires_at: receipt["expires_at"],
      duplicate: receipt["duplicate"] === true,
    };
  }

  @Get(":runId")
  async getRun(
    @Req() request: ApiRequest,
    @Param("runId") runId: string,
  ): Promise<Record<string, unknown>> {
    if (!UUID_PATTERN.test(runId))
      throw new BadRequestException("Invalid AI run id.");
    const client = request.supabase;
    if (!client || !request.authUser) {
      throw new ForbiddenException("A verified user is required.");
    }
    const { data, error } = await client
      .from("assistant_ai_runs")
      .select(
        "run_id,request_id,status,created_at,expires_at,completed_at,result,user_message,error_code",
      )
      .eq("run_id", runId)
      .maybeSingle();
    if (error)
      throw new ServiceUnavailableException(
        "Could not load the AI run status.",
      );
    if (!data) throw new NotFoundException("AI run not found.");

    const expired =
      data.status === "queued" && Date.parse(data.expires_at) <= Date.now();
    return {
      run_id: data.run_id,
      request_id: data.request_id,
      status: expired ? "failed" : data.status,
      created_at: data.created_at,
      expires_at: data.expires_at,
      completed_at: data.completed_at,
      result: expired ? null : data.result,
      user_message: expired
        ? "คำขอนี้หมดอายุแล้ว เพราะ AI ไม่พร้อมภายใน 10 นาที กรุณาส่งใหม่"
        : data.user_message,
      error_code: expired ? "request_expired" : data.error_code,
    };
  }
}

export function readRunTokenSecret(): string {
  const secret = process.env["AI_RUN_TOKEN_SECRET"]?.trim() ?? "";
  if (Buffer.byteLength(secret, "utf8") < 32) {
    throw new ServiceUnavailableException(
      "AI run capability signing is not configured.",
    );
  }
  return secret;
}

export function createServiceClient() {
  const url = process.env["SUPABASE_URL"]?.trim();
  const secretKey = process.env["SUPABASE_SECRET_KEY"]?.trim();
  if (!url || !secretKey || secretKey.startsWith("sb_publishable_")) {
    throw new ServiceUnavailableException(
      "Trusted AI run operations are not configured.",
    );
  }
  return createClient(url, secretKey, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
  });
}

function readTtlSeconds(): number {
  const ttl = Number(process.env["AI_RUN_TTL_SECONDS"] ?? "600");
  if (!Number.isInteger(ttl) || ttl < 300 || ttl > 600) {
    throw new ServiceUnavailableException(
      "AI run TTL must be between 300 and 600 seconds.",
    );
  }
  return ttl;
}

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
