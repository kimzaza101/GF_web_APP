import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Req,
  Res,
  ServiceUnavailableException,
  UseGuards,
} from "@nestjs/common";
import type { ServerResponse } from "node:http";
import { createHash } from "node:crypto";
import {
  REV4_AUDIO_OBJECT_MAX_BYTES,
  REV4_AUDIO_RELAY_CHUNK_BYTES,
} from "@secretary/contracts";
import {
  LocalSessionGuard,
  type LocalAuthenticatedRequest,
} from "../local-auth/local-session.guard.js";
import { AudioCacheService } from "./audio-cache.service.js";
import { Rev4ConversationService } from "./rev4-conversation.service.js";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_TEXT_BYTES = 8192;
const MAX_CHUNK_CHARACTERS = 450;
const MAX_CHUNK_BYTES = 8 * 1024 * 1024;
const MAX_TOTAL_AUDIO_BYTES = 32 * 1024 * 1024;
const MAX_CHUNKS = 20;
const TTS_TIMEOUT_MS = 240_000;

interface AudioChunkResponse {
  audioId: string;
  audioUrl: string;
  durationMs: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function localTtsBaseUrl(): string {
  const raw = process.env["LOCAL_TTS_BASE_URL"] || "http://127.0.0.1:8090";
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new ServiceUnavailableException(
      "Local speech service is not configured.",
    );
  }
  if (
    parsed.protocol !== "http:" ||
    parsed.hostname !== "127.0.0.1" ||
    parsed.username ||
    parsed.password ||
    !["", "/"].includes(parsed.pathname) ||
    parsed.search ||
    parsed.hash
  ) {
    throw new ServiceUnavailableException(
      "Local speech service must use loopback HTTP.",
    );
  }
  return parsed.origin;
}

function splitSpeechText(text: string): string[] {
  const segments: string[] = [];
  let current = "";
  let characters = 0;
  for (const character of text) {
    const isCombiningMark = /\p{M}/u.test(character);
    if (characters >= MAX_CHUNK_CHARACTERS && !isCombiningMark) {
      if (current.trim()) segments.push(current.trim());
      current = "";
      characters = 0;
    }
    current += character;
    if (!isCombiningMark) characters += 1;
  }
  if (current.trim()) segments.push(current.trim());
  if (segments.length === 0 || segments.length > MAX_CHUNKS) {
    throw new BadRequestException(
      "Assistant message is too long to synthesize.",
    );
  }
  return segments;
}

async function readBoundedAudio(response: Response): Promise<Buffer> {
  if (!response.body) {
    throw new ServiceUnavailableException("Speech service returned no audio.");
  }
  const declaredLength = Number(response.headers.get("content-length") || "0");
  if (declaredLength > MAX_CHUNK_BYTES) {
    throw new ServiceUnavailableException(
      "Speech audio exceeds the size limit.",
    );
  }
  const reader = response.body.getReader();
  const parts: Buffer[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_CHUNK_BYTES) {
        await reader.cancel();
        throw new ServiceUnavailableException(
          "Speech audio exceeds the size limit.",
        );
      }
      parts.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = Buffer.concat(parts, totalBytes);
  if (
    bytes.length < 44 ||
    bytes.toString("ascii", 0, 4) !== "RIFF" ||
    bytes.toString("ascii", 8, 12) !== "WAVE"
  ) {
    throw new ServiceUnavailableException(
      "Speech service returned invalid WAV audio.",
    );
  }
  return bytes;
}

@Controller("audio")
@UseGuards(LocalSessionGuard)
export class AudioController {
  constructor(
    private readonly audioCache: AudioCacheService,
    private readonly conversations: Rev4ConversationService,
  ) {}

  @Post("synthesize")
  async synthesize(
    @Body() body: unknown,
    @Req() request: LocalAuthenticatedRequest,
  ): Promise<{
    items: AudioChunkResponse[];
    totalDurationMs: number;
    sampleRate: 24000;
  }> {
    if (process.env["LOCAL_AUDIO_ENABLED"]?.trim().toLowerCase() !== "true") {
      throw new ServiceUnavailableException("Local speech output is disabled.");
    }
    if (
      !isRecord(body) ||
      Object.keys(body).some(
        (key) => !["conversationId", "messageId"].includes(key),
      )
    ) {
      throw new BadRequestException(
        "Request must contain only conversationId and messageId.",
      );
    }
    const conversationId = body["conversationId"];
    const messageId = body["messageId"];
    if (
      typeof conversationId !== "string" ||
      !UUID_REGEX.test(conversationId) ||
      typeof messageId !== "string" ||
      !UUID_REGEX.test(messageId)
    ) {
      throw new BadRequestException(
        "Conversation and message IDs must be UUIDs.",
      );
    }
    const principal = request.rev4Principal;
    if (!principal) throw new BadRequestException("Session is missing.");
    const message = await this.conversations.getCompletedAssistantMessage(
      principal.ownerId,
      conversationId,
      messageId,
    );
    const text = message.content.normalize("NFC").trim();
    if (!text || Buffer.byteLength(text, "utf8") > MAX_TEXT_BYTES) {
      throw new BadRequestException(
        "Assistant message is empty or exceeds the speech limit.",
      );
    }

    const token = process.env["LOCAL_TTS_AUTH_TOKEN"]?.trim();
    if (!token) {
      throw new ServiceUnavailableException(
        "Local speech credentials are not configured.",
      );
    }
    const baseUrl = localTtsBaseUrl();
    const chunks = splitSpeechText(text);
    const audioParts: Array<{ bytes: Buffer; durationMs: number }> = [];
    let totalBytes = 0;
    const headers = {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      "Content-Type": "application/json",
    };

    for (const chunk of chunks) {
      let remoteAudioId: string | null = null;
      try {
        const synthResponse = await fetch(`${baseUrl}/v1/tts`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            text: chunk,
            voice_id: "secretary_main",
            preferred_engine: "f5_thai",
            conversation_id: conversationId,
            message_id: messageId,
          }),
          signal: AbortSignal.timeout(TTS_TIMEOUT_MS),
        });
        if (!synthResponse.ok) {
          throw new ServiceUnavailableException(
            "Local speech synthesis is unavailable.",
          );
        }
        const synthPayload: unknown = await synthResponse.json();
        if (
          !isRecord(synthPayload) ||
          synthPayload["engine"] !== "f5_thai" ||
          synthPayload["fallback_used"] !== false ||
          synthPayload["format"] !== "wav" ||
          synthPayload["sample_rate"] !== 24000 ||
          !Number.isSafeInteger(synthPayload["duration_ms"]) ||
          Number(synthPayload["duration_ms"]) <= 0 ||
          typeof synthPayload["audio_url"] !== "string"
        ) {
          throw new ServiceUnavailableException(
            "Local speech service returned an invalid result.",
          );
        }
        const audioUrl = synthPayload["audio_url"];
        const audioMatch = /^\/v1\/audio\/([0-9a-f-]{36})\.wav$/i.exec(
          audioUrl,
        );
        if (!audioMatch || !UUID_REGEX.test(audioMatch[1])) {
          throw new ServiceUnavailableException(
            "Local speech service returned an invalid audio reference.",
          );
        }
        remoteAudioId = audioMatch[1];
        const audioResponse = await fetch(
          `${baseUrl}/v1/audio/${remoteAudioId}.wav`,
          {
            headers: { Authorization: `Bearer ${token}`, Accept: "audio/wav" },
            signal: AbortSignal.timeout(TTS_TIMEOUT_MS),
          },
        );
        if (
          !audioResponse.ok ||
          !audioResponse.headers
            .get("content-type")
            ?.toLowerCase()
            .startsWith("audio/wav")
        ) {
          throw new ServiceUnavailableException(
            "Local speech service returned no WAV audio.",
          );
        }
        const bytes = await readBoundedAudio(audioResponse);
        totalBytes += bytes.length;
        if (totalBytes > MAX_TOTAL_AUDIO_BYTES) {
          throw new ServiceUnavailableException(
            "Synthesized message exceeds the audio size limit.",
          );
        }
        audioParts.push({
          bytes,
          durationMs: Number(synthPayload["duration_ms"]),
        });
      } catch (error) {
        if (
          error instanceof BadRequestException ||
          error instanceof ServiceUnavailableException
        ) {
          throw error;
        }
        throw new ServiceUnavailableException("Local speech synthesis failed.");
      } finally {
        if (remoteAudioId) {
          try {
            await fetch(`${baseUrl}/v1/audio/${remoteAudioId}.wav`, {
              method: "DELETE",
              headers: { Authorization: `Bearer ${token}` },
              signal: AbortSignal.timeout(2_000),
            });
          } catch {
            // The TTS service's bounded 15-minute in-memory TTL is the fallback cleanup.
          }
        }
      }
    }

    const scope = {
      ownerId: principal.ownerId,
      sessionId: principal.sessionId,
      conversationId,
      messageId,
    };
    const items = audioParts.map(({ bytes, durationMs }) => {
      const audioId = this.audioCache.store(bytes, scope, {
        durationMs,
        sampleRate: 24000,
      });
      return { audioId, audioUrl: `/audio/${audioId}`, durationMs };
    });
    return {
      items,
      totalDurationMs: items.reduce(
        (total, item) => total + item.durationMs,
        0,
      ),
      sampleRate: 24000,
    };
  }

  @Get(":id")
  getAudio(
    @Param("id") id: string,
    @Req() request: LocalAuthenticatedRequest,
    @Res() response: ServerResponse,
  ): void {
    if (!UUID_REGEX.test(id))
      throw new NotFoundException("Audio object not found or expired.");
    const principal = request.rev4Principal;
    const audio = principal
      ? this.audioCache.get(id, principal.ownerId, principal.sessionId)
      : null;
    if (!audio)
      throw new NotFoundException("Audio object not found or expired.");
    response.writeHead(200, {
      "Content-Type": audio.mime,
      "Content-Length": audio.bytes.length,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });
    response.end(audio.bytes);
  }

  @Get(":id/chunks/:index")
  getAudioRelayChunk(
    @Param("id") id: string,
    @Param("index") rawIndex: string,
    @Req() request: LocalAuthenticatedRequest,
    @Res() response: ServerResponse,
  ): void {
    const principal = request.rev4Principal;
    if (
      !UUID_REGEX.test(id) ||
      !/^(?:0|[1-9]\d{0,1})$/u.test(rawIndex) ||
      !principal
    ) {
      throw new NotFoundException("Audio object not found or expired.");
    }
    const audio = this.audioCache.get(
      id,
      principal.ownerId,
      principal.sessionId,
    );
    if (
      !audio ||
      audio.mime !== "audio/wav" ||
      audio.bytes.length < 44 ||
      audio.bytes.length > REV4_AUDIO_OBJECT_MAX_BYTES ||
      audio.bytes.toString("ascii", 0, 4) !== "RIFF" ||
      audio.bytes.toString("ascii", 8, 12) !== "WAVE"
    ) {
      throw new NotFoundException("Audio object not found or expired.");
    }
    const chunkCount = Math.ceil(
      audio.bytes.length / REV4_AUDIO_RELAY_CHUNK_BYTES,
    );
    const index = Number(rawIndex);
    if (!Number.isSafeInteger(index) || index < 0 || index >= chunkCount) {
      throw new NotFoundException("Audio chunk not found or expired.");
    }
    const offset = index * REV4_AUDIO_RELAY_CHUNK_BYTES;
    const bytes = audio.bytes.subarray(
      offset,
      Math.min(offset + REV4_AUDIO_RELAY_CHUNK_BYTES, audio.bytes.length),
    );
    response.writeHead(200, {
      "Content-Type": "application/json",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });
    response.end(
      JSON.stringify({
        version: 1,
        audioId: id,
        index,
        offset,
        chunkCount,
        totalBytes: audio.bytes.length,
        chunkByteLength: bytes.length,
        audioSha256: audio.audioSha256,
        chunkSha256: createHash("sha256").update(bytes).digest("hex"),
        audioBase64: bytes.toString("base64"),
      }),
    );
  }

  @Delete(":id")
  @HttpCode(204)
  deleteAudio(
    @Param("id") id: string,
    @Req() request: LocalAuthenticatedRequest,
  ): void {
    const principal = request.rev4Principal;
    if (
      !UUID_REGEX.test(id) ||
      !principal ||
      !this.audioCache.delete(id, principal.ownerId, principal.sessionId)
    ) {
      throw new NotFoundException("Audio object not found or expired.");
    }
  }
}
