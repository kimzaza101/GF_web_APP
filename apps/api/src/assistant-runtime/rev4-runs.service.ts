import { Injectable, Logger } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { Rev4RunGrant } from "@secretary/contracts";
import { ProfilesRepository } from "../local-data/profiles.repository.js";
import { assertValidTimeSettings } from "../local-data/time-settings.js";
import {
  Rev4EventStreamError,
  Rev4EventStreamValidator,
} from "./rev4-event-stream.js";
import { signRev4RunGrant } from "./rev4-grant-signature.js";

export interface ClientRunPayload {
  conversationId: string;
  input: {
    text: string;
    source?: "text" | "voice";
    audioObjectId?: string;
  };
  enableAudio?: boolean;
}

export type RunGrantPayload = Rev4RunGrant;

export interface Rev4RunRuntimeOverrides {
  runId?: string;
  requestId?: string;
  messageId?: string;
  history?: Array<{ id: string; role: "user" | "assistant"; text: string }>;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface CoreInputPayload {
  contractVersion: "r4-ipc/0.1";
  runId: string;
  requestId: string;
  conversationId: string;
  messageId: string;
  epoch: number;
  principal: {
    ownerId: string;
    deviceId: string;
  };
  input: {
    text: string;
    source: "text" | "voice";
    audioObjectId?: string;
  };
  referenceNow: string;
  timezone: string;
  locale: string;
  deadlineAt: string;
  grantId: string;
  allowedTools: Array<{
    publicName: string;
    executorKey: string;
    schemaVersion: string;
    effect: "read" | "write";
    argumentsSchema: Record<string, unknown>;
  }>;
  history: Array<{ id: string; role: "user" | "assistant"; text: string }>;
  personaKey: string;
}

@Injectable()
export class Rev4RunsService {
  constructor(private readonly profilesRepository?: ProfilesRepository) {}

  private readonly logger = new Logger(Rev4RunsService.name);
  private readonly gatewayBaseUrl =
    process.env["AI_GATEWAY_URL"] || "http://127.0.0.1:3002";
  private readonly activeAbortControllers = new Map<string, AbortController>();

  private get gatewayToken(): string {
    const token = process.env["AI_GATEWAY_TOKEN"];
    if (!token || Buffer.byteLength(token, "utf8") < 32) {
      throw new Error(
        "AI_GATEWAY_TOKEN must be configured with at least 32 bytes.",
      );
    }
    return token;
  }

  async executeRun(
    payload: ClientRunPayload,
    ownerId: string,
    deviceId: string,
    onEvent?: (event: Record<string, unknown>) => void,
    externalSignal?: AbortSignal,
    runtime: Rev4RunRuntimeOverrides = {},
  ): Promise<{ runId: string; events: Record<string, unknown>[] }> {
    if (!payload?.input || typeof payload.input.text !== "string") {
      throw new Error("Rev4 input must include text.");
    }
    if (
      !UUID_REGEX.test(payload.conversationId) ||
      !UUID_REGEX.test(ownerId) ||
      !UUID_REGEX.test(deviceId)
    ) {
      throw new Error(
        "Rev4 conversation, owner, and device identifiers must be UUIDs.",
      );
    }
    if (
      (payload.input.source ?? "text") !== "text" ||
      payload.input.audioObjectId !== undefined ||
      payload.enableAudio === true
    ) {
      throw new Error("Audio input and output are disabled in R4-IPC v0.1.");
    }
    if (
      !payload.input.text.trim() ||
      Buffer.byteLength(payload.input.text, "utf8") > 8192
    ) {
      throw new Error("Rev4 text input must be non-empty and at most 8 KiB.");
    }

    const gatewayToken = this.gatewayToken;
    const runId = runtime.runId ?? randomUUID();
    const requestId = runtime.requestId ?? randomUUID();
    const messageId = runtime.messageId ?? randomUUID();
    if (
      !UUID_REGEX.test(runId) ||
      !UUID_REGEX.test(requestId) ||
      !UUID_REGEX.test(messageId)
    ) {
      throw new Error("Rev4 run runtime identifiers must be UUIDs.");
    }
    const grantId = randomUUID();
    const epoch = 1;
    const now = new Date();
    const deadline = new Date(Date.now() + 600000); // 10 minutes
    const profile = this.profilesRepository?.get(ownerId);
    const timezone = profile?.timezone || "Asia/Bangkok";
    const locale = profile?.locale || "th-TH";
    assertValidTimeSettings(timezone, locale);

    const grant: RunGrantPayload = signRev4RunGrant({
      issuer: "rev4-system",
      audience: "rev4-ai-core",
      runId,
      requestId,
      ownerId,
      deviceId,
      epoch,
      tools: ["agenda.today.read"],
      serviceScopes: ["agenda.today.read"],
      issuedAt: now.toISOString(),
      expiresAt: deadline.toISOString(),
      jti: randomUUID(),
    });

    const coreInput: CoreInputPayload = {
      contractVersion: "r4-ipc/0.1",
      runId,
      requestId,
      conversationId: payload.conversationId,
      messageId,
      epoch,
      principal: {
        ownerId,
        deviceId,
      },
      input: {
        text: payload.input.text,
        source: "text",
      },
      referenceNow: now.toISOString(),
      timezone,
      locale,
      deadlineAt: deadline.toISOString(),
      grantId,
      allowedTools: [
        {
          publicName: "get_today_agenda",
          executorKey: "agenda.today.read",
          schemaVersion: "1",
          effect: "read",
          argumentsSchema: {
            type: "object",
            properties: {},
            required: [],
            additionalProperties: false,
          },
        },
      ],
      history: runtime.history ?? [],
      personaKey: "default",
    };

    const abortController = new AbortController();
    this.activeAbortControllers.set(runId, abortController);
    const abortOnExternalSignal = (): void => abortController.abort();

    if (externalSignal) {
      if (externalSignal.aborted) abortController.abort();
      else
        externalSignal.addEventListener("abort", abortOnExternalSignal, {
          once: true,
        });
    }

    const events: Record<string, unknown>[] = [];
    const streamValidator = new Rev4EventStreamValidator(runId, epoch);
    const maxEventLineBytes = 64 * 1024;
    const maxRunEventBytes = 2 * 1024 * 1024;
    let runEventBytes = 0;

    const consumeEventLine = (line: string): void => {
      const lineBytes = Buffer.byteLength(line, "utf8");
      if (lineBytes > maxEventLineBytes) {
        throw new Error("Gateway event line exceeds the Rev4 limit.");
      }
      runEventBytes += lineBytes + 1;
      if (runEventBytes > maxRunEventBytes) {
        throw new Error("Gateway event stream exceeds the Rev4 run limit.");
      }

      const parsed: unknown = JSON.parse(line);
      const event = streamValidator.accept(parsed);
      const eventRecord = event as unknown as Record<string, unknown>;
      events.push(eventRecord);
      onEvent?.(eventRecord);
    };

    try {
      const res = await fetch(`${this.gatewayBaseUrl}/internal/rev4/runs`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${gatewayToken}`,
        },
        body: JSON.stringify({
          coreInput,
          grant,
          options: {
            enableAudio: false,
          },
        }),
        signal: abortController.signal,
      });

      if (!res.ok) {
        throw new Error(`Gateway returned HTTP ${res.status}`);
      }

      const reader = res.body?.getReader();
      if (!reader) {
        throw new Error("No readable response body from Gateway");
      }

      const decoder = new TextDecoder("utf8");
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          buffer += decoder.decode();
          break;
        }

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";
        if (Buffer.byteLength(buffer, "utf8") > maxEventLineBytes) {
          throw new Error("Gateway event line exceeds the Rev4 limit.");
        }

        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            consumeEventLine(line);
          } catch (error) {
            if (error instanceof Rev4EventStreamError) {
              this.logger.warn("Rejected invalid Rev4 Gateway event stream.");
            }
            throw error;
          }
        }
      }

      if (buffer.trim()) {
        try {
          consumeEventLine(buffer.trim());
        } catch (error) {
          if (error instanceof Rev4EventStreamError) {
            this.logger.warn("Rejected invalid Rev4 Gateway event stream.");
          }
          throw error;
        }
      }

      streamValidator.assertComplete();

      return { runId, events };
    } catch (error) {
      abortController.abort();
      throw error;
    } finally {
      externalSignal?.removeEventListener("abort", abortOnExternalSignal);
      this.activeAbortControllers.delete(runId);
    }
  }

  async cancelRun(runId: string): Promise<{ ok: boolean; cancelled: boolean }> {
    const localController = this.activeAbortControllers.get(runId);
    if (localController) {
      localController.abort();
      this.activeAbortControllers.delete(runId);
    }

    try {
      const res = await fetch(
        `${this.gatewayBaseUrl}/internal/rev4/runs/${runId}/cancel`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${this.gatewayToken}`,
          },
        },
      );
      if (res.ok) {
        const data = await res.json();
        return { ok: true, cancelled: !!data.cancelled };
      }
    } catch (e) {
      this.logger.warn(`Failed to cancel run on gateway: ${e}`);
    }

    return { ok: true, cancelled: !!localController };
  }
}
