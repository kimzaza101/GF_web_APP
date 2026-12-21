import { Injectable, inject } from "@angular/core";
import {
  ApiRoutes,
  Rev4ConversationActiveRunResponseSchema,
  Rev4ConversationDeleteResponseSchema,
  Rev4ConversationListSchema,
  Rev4ConversationMessageListSchema,
  Rev4ConversationSummarySchema,
  Rev4CoreEventSchema,
  REV4_AUDIO_OBJECT_MAX_BYTES,
  REV4_AUDIO_RELAY_CHUNK_BYTES,
  Rev4AudioRelayChunkSchema,
  Rev4RunCancelResponseSchema,
  Rev4RunEventBatchSchema,
  Rev4RunSubmitResponseSchema,
  Rev4RunStatusSchema,
  Rev4RecoveryTombstonePageSchema,
  Rev4RecoveryTombstoneReleaseResponseSchema,
  Rev4WriteConfirmationDecisionResponseSchema,
  Rev4WriteConfirmationListSchema,
  type Rev4RecoveryTombstone,
  type Rev4ConversationMessage,
  type Rev4ConversationActiveRun,
  type Rev4ConversationDeleteResponse,
  type Rev4ConversationSummary,
  type Rev4CoreEvent,
  type Rev4RunCancelResponse,
  type Rev4RunSubmitResponse,
  type Rev4RunStatus,
  type Rev4WriteConfirmationDecisionResponse,
  type Rev4WriteConfirmationSummary,
} from "@secretary/contracts";

import { ApiClientService } from "./api-client.service";
import { localApiErrorMessage } from "./local-api-error.mjs";
import { consumeRunEventBatches } from "./rev4-event-batch-stream.mjs";
import { replayRunEventBatches } from "./rev4-event-batch-replay.mjs";
import { RUNTIME_CONFIG } from "./runtime-config";
import { DeviceAllDayService } from "./device-all-day.service";
import { ProfileApiService } from "./profile-api.service";
import { resolveCalendarQuestion } from "@secretary/contracts";

export type ConversationItem = Rev4ConversationSummary;
export type MessageItem = Rev4ConversationMessage;
export type RunSubmitResponse = Rev4RunSubmitResponse;
export type RunCancelResponse = Rev4RunCancelResponse;
export type StreamEvent = Rev4CoreEvent;
export type WriteConfirmationItem = Rev4WriteConfirmationSummary;
export type WriteConfirmationDecisionResponse =
  Rev4WriteConfirmationDecisionResponse;

export interface SynthesizedMessageAudioItem {
  audioId: string;
  blob: Blob;
  durationMs: number;
}

const AUDIO_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_AUDIO_ITEMS = 20;
const MAX_AUDIO_BYTES = 32 * 1024 * 1024;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

export type RetainedConversationTombstone = Rev4RecoveryTombstone;

export class ChatSubmissionRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ChatSubmissionRejectedError";
  }
}

const DEFINITE_SUBMISSION_REJECTION_STATUSES = new Set([
  400, 401, 403, 404, 405, 409, 413, 415, 422,
]);

class StreamClientError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = "StreamClientError";
  }
}

const MAX_RECONNECT_ATTEMPTS = 7;
const BASE_RECONNECT_DELAY_MS = 250;
const MAX_RECONNECT_DELAY_MS = 6_000;

@Injectable({ providedIn: "root" })
export class ChatApiService {
  private readonly calendarContext = inject(DeviceAllDayService);
  private readonly calendarProfile = inject(ProfileApiService);
  private readonly api = inject(ApiClientService);
  private readonly config = inject(RUNTIME_CONFIG);

  async createConversation(): Promise<ConversationItem> {
    const value = await this.api.requestLocal<unknown>(
      ApiRoutes.conversations,
      {
        method: "POST",
        body: JSON.stringify({}),
      },
    );
    return Rev4ConversationSummarySchema.parse(value);
  }

  async listConversations(): Promise<ConversationItem[]> {
    const value = await this.api.requestLocal<unknown>(ApiRoutes.conversations);
    return Rev4ConversationListSchema.parse(value);
  }

  async replayRecoveryTombstones(): Promise<{
    success: true;
    tombstonesChecked: number;
    replayed: number;
  }> {
    const value = await this.api.requestLocal<unknown>(
      "conversations/recovery/tombstones/replay",
      { method: "POST" },
    );
    if (
      !isRecord(value) ||
      value["success"] !== true ||
      !Number.isSafeInteger(value["tombstonesChecked"]) ||
      !Number.isSafeInteger(value["replayed"])
    ) {
      throw new Error("ระบบกู้คืนข้อมูลลบที่ค้างอยู่ไม่สำเร็จ");
    }
    return {
      success: true,
      tombstonesChecked: Number(value["tombstonesChecked"]),
      replayed: Number(value["replayed"]),
    };
  }

  async listRetainedConversationTombstones(): Promise<
    RetainedConversationTombstone[]
  > {
    const result: RetainedConversationTombstone[] = [];
    const seenConversationIds = new Set<string>();
    let afterCreatedAt: string | null = null;
    let afterConversationId: string | null = null;
    for (let page = 0; page <= 200; page += 1) {
      const query = new URLSearchParams({ limit: "500" });
      if (afterCreatedAt !== null && afterConversationId !== null) {
        query.set("afterCreatedAt", afterCreatedAt);
        query.set("afterConversationId", afterConversationId);
      }
      const data = await this.api.requestLocal<unknown>(
        `${ApiRoutes.recoveryTombstones}?${query.toString()}`,
      );
      const pageResponse = Rev4RecoveryTombstonePageSchema.safeParse(data);
      if (!pageResponse.success) {
        throw new Error("รายการ tombstone สำหรับการกู้คืนโหลดไม่สำเร็จ");
      }
      const parsed = pageResponse.data;
      for (const tombstone of parsed) {
        const key = tombstone.conversationId.toLowerCase();
        if (seenConversationIds.has(key)) {
          throw new Error("รายการ tombstone สำหรับการกู้คืนมีข้อมูลซ้ำ");
        }
        seenConversationIds.add(key);
        result.push(tombstone);
      }
      if (result.length > 100_000) {
        throw new Error("จำนวน tombstone เกินขีดจำกัดที่ปลอดภัย");
      }
      if (parsed.length < 500) return result;
      const last: RetainedConversationTombstone | undefined = parsed.at(-1);
      if (!last) return result;
      afterCreatedAt = last.createdAt;
      afterConversationId = last.conversationId;
    }
    throw new Error("จำนวน tombstone เกินขีดจำกัดที่ปลอดภัย");
  }

  async releaseConversationTombstoneAfterBackupRetirement(
    conversationId: string,
    allOlderBackupsRetired: boolean,
  ): Promise<void> {
    if (!UUID_PATTERN.test(conversationId) || allOlderBackupsRetired !== true) {
      throw new Error(
        "ต้องยืนยันว่าลบหรือหมุนเวียน backup เก่าทั้งหมดแล้วก่อนลบ tombstone",
      );
    }
    const data = await this.api.requestLocal<unknown>(
      `${ApiRoutes.recoveryTombstones}/${conversationId}/release`,
      {
        method: "POST",
        body: JSON.stringify({ allOlderBackupsRetired: true }),
      },
    );
    const parsed = Rev4RecoveryTombstoneReleaseResponseSchema.safeParse(data);
    if (!parsed.success || parsed.data.conversationId !== conversationId) {
      throw new Error(
        "ลบ tombstone ไม่สำเร็จหรือ backup เก่ายังไม่ถูกลบหรือหมุนเวียน",
      );
    }
  }

  async deleteConversation(
    conversationId: string,
  ): Promise<Rev4ConversationDeleteResponse> {
    const value = await this.api.requestLocal<unknown>(
      `${ApiRoutes.conversations}/${conversationId}`,
      { method: "DELETE" },
    );
    return Rev4ConversationDeleteResponseSchema.parse(value);
  }

  async listMessages(conversationId: string): Promise<MessageItem[]> {
    const value = await this.api.requestLocal<unknown>(
      `${ApiRoutes.conversations}/${conversationId}/messages`,
    );
    return Rev4ConversationMessageListSchema.parse(value);
  }

  async getActiveRun(
    conversationId: string,
  ): Promise<Rev4ConversationActiveRun | null> {
    const value = await this.api.requestLocal<unknown>(
      `${ApiRoutes.conversations}/${conversationId}/active-run`,
    );
    return Rev4ConversationActiveRunResponseSchema.parse(value).activeRun;
  }

  async getRunStatus(
    runId: string,
    conversationId: string,
  ): Promise<Rev4RunStatus> {
    if (!UUID_PATTERN.test(runId) || !UUID_PATTERN.test(conversationId)) {
      throw new Error("Run status scope is invalid.");
    }
    const value = await this.api.requestLocal<unknown>(
      `${ApiRoutes.runs}/${runId}`,
      { method: "GET", cache: "no-store" },
    );
    const status = Rev4RunStatusSchema.parse(value);
    if (status.id !== runId || status.conversationId !== conversationId) {
      throw new Error("Run status does not match the selected conversation.");
    }
    return status;
  }

  async replayRunEventsThrough(
    runId: string,
    throughSequence: number,
    onEvent: (event: StreamEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    await replayRunEventBatches<StreamEvent>({
      runId,
      throughSequence,
      signal,
      requestBatch: (afterSequence, requestSignal) =>
        this.api.requestLocalResponse(
          `${ApiRoutes.runs}/${runId}/events/batch?afterSequence=${afterSequence}`,
          { method: "GET", signal: requestSignal },
        ),
      parseBatch: (value) => Rev4RunEventBatchSchema.safeParse(value),
      onEvent,
    });
  }

  async synthesizeMessageAudio(
    conversationId: string,
    messageId: string,
  ): Promise<SynthesizedMessageAudioItem[]> {
    const response = await this.api.requestLocal<unknown>("audio/synthesize", {
      method: "POST",
      body: JSON.stringify({ conversationId, messageId }),
    });
    const knownAudioIds =
      isRecord(response) && Array.isArray(response["items"])
        ? response["items"].flatMap((item) =>
            isRecord(item) &&
            typeof item["audioId"] === "string" &&
            AUDIO_ID_PATTERN.test(item["audioId"])
              ? [item["audioId"]]
              : [],
          )
        : [];

    try {
      if (!isRecord(response) || !Array.isArray(response["items"])) {
        throw new Error("บริการเสียงส่งข้อมูลกลับมาไม่ถูกต้อง");
      }
      if (
        response["items"].length < 1 ||
        response["items"].length > MAX_AUDIO_ITEMS
      ) {
        throw new Error("จำนวนไฟล์เสียงที่ได้รับไม่ถูกต้อง");
      }

      const items: SynthesizedMessageAudioItem[] = [];
      let totalBytes = 0;
      for (const item of response["items"]) {
        if (
          !isRecord(item) ||
          typeof item["audioId"] !== "string" ||
          !AUDIO_ID_PATTERN.test(item["audioId"]) ||
          item["audioUrl"] !== `/audio/${item["audioId"]}` ||
          !Number.isSafeInteger(item["durationMs"]) ||
          Number(item["durationMs"]) <= 0
        ) {
          throw new Error("บริการเสียงส่งข้อมูลกลับมาไม่ถูกต้อง");
        }
        const blob = await this.fetchAudioObject(item["audioId"]);
        totalBytes += blob.size;
        if (
          blob.size < 44 ||
          blob.size > 8 * 1024 * 1024 ||
          totalBytes > MAX_AUDIO_BYTES ||
          !blob.type.toLowerCase().startsWith("audio/wav")
        ) {
          throw new Error("ไฟล์เสียงไม่ผ่านการตรวจสอบ");
        }
        const header = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
        if (
          String.fromCharCode(...header.slice(0, 4)) !== "RIFF" ||
          String.fromCharCode(...header.slice(8, 12)) !== "WAVE"
        ) {
          throw new Error("ไฟล์เสียงไม่ใช่ WAV ที่ถูกต้อง");
        }
        items.push({
          audioId: item["audioId"],
          blob,
          durationMs: Number(item["durationMs"]),
        });
      }
      return items;
    } catch (error) {
      await Promise.all(
        knownAudioIds.map((audioId) =>
          this.deleteAudio(audioId).catch(() => undefined),
        ),
      );
      throw error;
    }
  }

  async deleteAudio(audioId: string): Promise<void> {
    if (!AUDIO_ID_PATTERN.test(audioId)) return;
    await this.api.requestLocal<unknown>(`audio/${audioId}`, {
      method: "DELETE",
    });
  }

  async fetchAudioObject(audioObjectId: string): Promise<Blob> {
    if (!AUDIO_ID_PATTERN.test(audioObjectId)) {
      throw new Error("รหัสเสียงไม่ถูกต้อง");
    }
    const blob = this.config.remoteRelayEnabled
      ? await this.fetchRelayAudioObject(audioObjectId)
      : await this.api.requestLocalBlob("/audio/" + audioObjectId);
    if (
      blob.type.toLowerCase().split(";")[0] !== "audio/wav" ||
      blob.size < 44 ||
      blob.size > REV4_AUDIO_OBJECT_MAX_BYTES
    ) {
      throw new Error("ไฟล์เสียงไม่ผ่านการตรวจสอบ WAV");
    }
    const header = new Uint8Array(await blob.slice(0, 44).arrayBuffer());
    const view = new DataView(
      header.buffer,
      header.byteOffset,
      header.byteLength,
    );
    const ascii = (start: number, end: number) =>
      String.fromCharCode(...header.slice(start, end));
    if (
      ascii(0, 4) !== "RIFF" ||
      ascii(8, 12) !== "WAVE" ||
      view.getUint32(24, true) !== 24_000
    ) {
      throw new Error("ไฟล์เสียงไม่ใช่ WAV 24 kHz");
    }
    return blob;
  }

  private async fetchRelayAudioObject(audioId: string): Promise<Blob> {
    const chunks: Uint8Array[] = [];
    let totalBytes: number | null = null;
    let chunkCount: number | null = null;
    let audioSha256: string | null = null;
    let nextOffset = 0;

    for (let index = 0; chunkCount === null || index < chunkCount; index += 1) {
      const raw: unknown = await this.api.requestLocal<unknown>(
        "/audio/" + audioId + "/chunks/" + index,
      );
      const chunk = Rev4AudioRelayChunkSchema.parse(raw);
      if (chunk.audioId !== audioId || chunk.index !== index) {
        throw new Error("ข้อมูลชิ้นเสียงไม่ตรงกับไฟล์ที่ร้องขอ");
      }
      if (totalBytes === null) {
        totalBytes = chunk.totalBytes;
        chunkCount = chunk.chunkCount;
        audioSha256 = chunk.audioSha256;
      } else if (
        chunk.totalBytes !== totalBytes ||
        chunk.chunkCount !== chunkCount ||
        chunk.audioSha256 !== audioSha256
      ) {
        throw new Error("ข้อมูลชิ้นเสียงไม่สอดคล้องกัน");
      }
      if (
        chunk.offset !== nextOffset ||
        chunk.chunkByteLength > REV4_AUDIO_RELAY_CHUNK_BYTES
      ) {
        throw new Error("ลำดับชิ้นเสียงไม่ถูกต้อง");
      }

      let binary: string;
      try {
        binary = atob(chunk.audioBase64);
      } catch {
        throw new Error("ข้อมูลเสียงเข้ารหัสไม่ถูกต้อง");
      }
      const bytes = new Uint8Array(binary.length);
      for (let byteIndex = 0; byteIndex < binary.length; byteIndex += 1) {
        bytes[byteIndex] = binary.charCodeAt(byteIndex);
      }
      if (bytes.byteLength !== chunk.chunkByteLength) {
        throw new Error("ขนาดชิ้นเสียงไม่ตรงกับข้อมูลกำกับ");
      }
      if ((await sha256Hex(bytes)) !== chunk.chunkSha256) {
        throw new Error("ตรวจสอบความถูกต้องของชิ้นเสียงไม่ผ่าน");
      }
      chunks.push(bytes);
      nextOffset += bytes.byteLength;
    }

    if (
      totalBytes === null ||
      audioSha256 === null ||
      nextOffset !== totalBytes ||
      totalBytes > REV4_AUDIO_OBJECT_MAX_BYTES
    ) {
      throw new Error("ขนาดไฟล์เสียงรวมไม่ถูกต้อง");
    }
    const bytes = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    if ((await sha256Hex(bytes)) !== audioSha256) {
      throw new Error("ตรวจสอบความถูกต้องของไฟล์เสียงไม่ผ่าน");
    }
    return new Blob([bytes], { type: "audio/wav" });
  }

  async sendMessage(
    conversationId: string,
    text: string,
    idempotencyKey: string,
    enableAudio = this.config.systemAudioEnabled,
  ): Promise<RunSubmitResponse> {
    let calendarSnapshot;
    if (resolveCalendarQuestion(text, new Date(), "Asia/Bangkok")) {
      const context = this.calendarContext;
      const timezone =
        this.calendarProfile.profile()?.timezone ??
        (await this.calendarProfile.load().catch(() => null))?.timezone ??
        "Asia/Bangkok";
      try {
        calendarSnapshot = await context.captureForQuestion(text, timezone);
      } catch (error) {
        throw new ChatSubmissionRejectedError(
          error instanceof Error ? error.message : "อ่านปฏิทินไม่สำเร็จ",
        );
      }
    }
    const response = await this.api.requestLocalResponse(
      `${ApiRoutes.conversations}/${conversationId}/messages`,
      {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: JSON.stringify({
          text,
          enableAudio,
          ...(calendarSnapshot ? { calendarSnapshot } : {}),
        }),
      },
    );
    const value: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const message = localApiErrorMessage(value, "ส่งข้อความไม่สำเร็จ");
      // A lost response, retryable HTTP failure or invalid success payload can
      // follow acceptance. Only authoritative input/auth rejections release it.
      if (DEFINITE_SUBMISSION_REJECTION_STATUSES.has(response.status)) {
        throw new ChatSubmissionRejectedError(message);
      }
      throw new Error(message);
    }
    return Rev4RunSubmitResponseSchema.parse(value);
  }

  async cancelRun(runId: string): Promise<RunCancelResponse> {
    const value = await this.api.requestLocal<unknown>(
      `${ApiRoutes.runs}/${runId}/cancel`,
      { method: "POST" },
    );
    return Rev4RunCancelResponseSchema.parse(value);
  }

  streamEvents(
    runId: string,
    onEvent: (event: StreamEvent) => void,
    onComplete: () => void,
    onError: (error: Error) => void,
    initialSequence = 0,
  ): () => void {
    const abortController = new AbortController();
    let cursor = initialSequence;

    if (this.config.remoteRelayEnabled) {
      void consumeRunEventBatches<StreamEvent>({
        runId,
        signal: abortController.signal,
        initialSequence: cursor,
        requestBatch: (afterSequence, signal) =>
          this.api.requestLocalResponse(
            `${ApiRoutes.runs}/${runId}/events/batch?afterSequence=${afterSequence}`,
            { method: "GET", signal },
          ),
        parseBatch: (value) => Rev4RunEventBatchSchema.safeParse(value),
        onEvent: (event) => {
          cursor = event.seq;
          onEvent(event);
        },
        onComplete: () => {
          onComplete();
          abortController.abort();
        },
        onError: (error) => onError(error),
      });
      return () => abortController.abort();
    }

    void (async () => {
      for (
        let attempt = 0;
        attempt <= MAX_RECONNECT_ATTEMPTS && !abortController.signal.aborted;
        attempt += 1
      ) {
        const cursorAtConnect = cursor;
        try {
          const headers = new Headers();
          if (cursor > 0) headers.set("Last-Event-ID", String(cursor));
          const response = await this.api.requestLocalResponse(
            `${ApiRoutes.runs}/${runId}/events`,
            { method: "GET", headers, signal: abortController.signal },
          );
          if (!response.ok || !response.body) {
            throw new StreamClientError(
              `เชื่อมต่อสตรีมไม่สำเร็จ (HTTP ${response.status})`,
              response.status === 429 || response.status >= 500,
            );
          }

          const reader = response.body.getReader();
          const decoder = new TextDecoder("utf-8");
          let buffer = "";
          let frameId: string | null = null;
          const frameData: string[] = [];
          let reachedTerminal = false;

          const dispatchFrame = (): void => {
            if (frameData.length === 0) {
              frameId = null;
              return;
            }

            let rawEvent: unknown;
            try {
              rawEvent = JSON.parse(frameData.join("\n")) as unknown;
            } catch {
              throw new StreamClientError("สตรีมส่งข้อมูลที่อ่านไม่ได้", false);
            }
            const parsed = Rev4CoreEventSchema.safeParse(rawEvent);
            if (!parsed.success || parsed.data.runId !== runId) {
              throw new StreamClientError(
                "สตรีมไม่ตรงกับสัญญา Rev4 หรือ run นี้",
                false,
              );
            }
            const eventId = Number(frameId);
            if (
              frameId === null ||
              !/^\d{1,10}$/u.test(frameId) ||
              eventId !== parsed.data.seq
            ) {
              throw new StreamClientError("ลำดับ SSE ไม่ถูกต้อง", false);
            }
            frameId = null;
            frameData.length = 0;

            if (parsed.data.seq <= cursor) return;
            if (parsed.data.seq !== cursor + 1) {
              throw new StreamClientError(
                "สตรีมขาด event sequence และไม่สามารถ resume ได้",
                false,
              );
            }
            cursor = parsed.data.seq;
            onEvent(parsed.data);
            if (
              parsed.data.type === "run.state" &&
              ["completed", "failed", "cancelled"].includes(
                parsed.data.data.state,
              )
            ) {
              reachedTerminal = true;
            }
          };

          const processLine = (line: string): void => {
            const normalized = line.replace(/\r$/u, "");
            if (normalized === "") {
              dispatchFrame();
              return;
            }
            if (normalized.startsWith(":")) return;
            const separator = normalized.indexOf(":");
            const field =
              separator < 0 ? normalized : normalized.slice(0, separator);
            const fieldValue =
              separator < 0
                ? ""
                : normalized.slice(separator + 1).replace(/^ /u, "");
            if (field === "id") frameId = fieldValue;
            else if (field === "data") frameData.push(fieldValue);
          };

          while (!abortController.signal.aborted && !reachedTerminal) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() ?? "";
            for (const line of lines) {
              processLine(line);
              if (reachedTerminal || abortController.signal.aborted) break;
            }
          }

          if (reachedTerminal) {
            await reader.cancel().catch(() => undefined);
            onComplete();
            abortController.abort();
            return;
          }
          if (abortController.signal.aborted) return;

          // Server may close a live stream during reconnect. Resume after the last accepted event.
          if (cursor !== cursorAtConnect) attempt = -1;
          throw new StreamClientError("สตรีมจบก่อน run เสร็จ", true);
        } catch (cause) {
          if (abortController.signal.aborted) return;
          const error =
            cause instanceof Error ? cause : new Error(String(cause));
          if (cause instanceof StreamClientError && !cause.retryable) {
            onError(error);
            return;
          }
          if (attempt >= MAX_RECONNECT_ATTEMPTS) {
            onError(error);
            return;
          }
          const retryDelay = Math.min(
            BASE_RECONNECT_DELAY_MS * 2 ** Math.max(attempt, 0),
            MAX_RECONNECT_DELAY_MS,
          );
          await abortableDelay(retryDelay, abortController.signal);
        }
      }
    })();

    return () => abortController.abort();
  }

  async listWriteConfirmations(
    conversationId: string,
  ): Promise<WriteConfirmationItem[]> {
    const value = await this.api.requestLocal<unknown>(
      `${ApiRoutes.conversations}/${conversationId}/write-confirmations`,
    );
    return Rev4WriteConfirmationListSchema.parse(value);
  }

  async confirmWriteConfirmation(
    conversationId: string,
    confirmationId: string,
    actionHash: string,
  ): Promise<WriteConfirmationDecisionResponse> {
    const value = await this.api.requestLocal<unknown>(
      `${ApiRoutes.conversations}/${conversationId}/write-confirmations/${confirmationId}/confirm`,
      {
        method: "POST",
        body: JSON.stringify({ actionHash }),
      },
    );
    return Rev4WriteConfirmationDecisionResponseSchema.parse(value);
  }

  async cancelWriteConfirmation(
    conversationId: string,
    confirmationId: string,
  ): Promise<WriteConfirmationDecisionResponse> {
    const value = await this.api.requestLocal<unknown>(
      `${ApiRoutes.conversations}/${conversationId}/write-confirmations/${confirmationId}/cancel`,
      {
        method: "POST",
        body: JSON.stringify({}),
      },
    );
    return Rev4WriteConfirmationDecisionResponseSchema.parse(value);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", copy));
  return Array.from(digest, (value) =>
    value.toString(16).padStart(2, "0"),
  ).join("");
}

function abortableDelay(
  milliseconds: number,
  signal: AbortSignal,
): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, milliseconds);
    const abort = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      resolve();
    };
    signal.addEventListener("abort", abort, { once: true });
  });
}
