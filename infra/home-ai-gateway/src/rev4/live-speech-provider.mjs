/**
 * Live Speech Provider for the local, authenticated TTS service.
 *
 * Audio is accepted only from the pinned 24 kHz F5 WAV path. Failures stay
 * visible to the caller; this provider never substitutes synthetic silence.
 */

import { SpeechProvider } from "./speech-provider.mjs";
import { ValidationError } from "./contracts.mjs";

const MAX_AUDIO_BYTES = 2 * 1024 * 1024;
const MAX_METADATA_BYTES = 64 * 1024;
const AUDIO_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

async function readBoundedResponse(response, maxBytes) {
  if (!response.body) throw new Error("tts response had no body");
  const declaredLength = Number(response.headers.get("content-length") || "0");
  if (declaredLength > maxBytes)
    throw new Error("tts response exceeds its size limit");
  const reader = response.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) {
        await reader.cancel();
        throw new Error("tts response exceeds its size limit");
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, length);
}

export class LiveSpeechProvider extends SpeechProvider {
  constructor(options = {}) {
    super();
    this.ttsBaseUrl =
      options.ttsBaseUrl ||
      process.env.LOCAL_TTS_BASE_URL ||
      "http://127.0.0.1:8090";
    this.authToken =
      options.authToken || process.env.LOCAL_TTS_AUTH_TOKEN || "";
    this.voiceId = options.voiceId || "secretary_main";
    this.preferredEngine = options.preferredEngine || "f5_thai";
  }

  async synthesizeSentence({ text, index, signal = null }) {
    if (signal?.aborted) {
      throw new ValidationError("RUN_CANCELLED", "TTS synthesis cancelled.");
    }
    if (!this.authToken) {
      throw new ValidationError(
        "AUDIO_UNAVAILABLE",
        "Local TTS credentials are not configured.",
      );
    }
    let baseUrl;
    try {
      const parsed = new URL(this.ttsBaseUrl);
      if (
        parsed.protocol !== "http:" ||
        parsed.hostname !== "127.0.0.1" ||
        parsed.username ||
        parsed.password ||
        !["", "/"].includes(parsed.pathname) ||
        parsed.search ||
        parsed.hash
      )
        throw new Error("not loopback");
      baseUrl = parsed.origin;
    } catch {
      throw new ValidationError(
        "AUDIO_UNAVAILABLE",
        "Local TTS must use loopback HTTP.",
      );
    }

    let audioId = null;
    // A run's cancellation signal must not replace the synthesis deadline.
    const synthesisSignal = signal
      ? AbortSignal.any([signal, AbortSignal.timeout(240_000)])
      : AbortSignal.timeout(240_000);
    try {
      const response = await fetch(`${baseUrl}/v1/tts`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.authToken}`,
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          text,
          voice_id: this.voiceId,
          preferred_engine: this.preferredEngine,
          chunk_index: index,
        }),
        signal: synthesisSignal,
      });
      if (
        !response.ok ||
        !response.headers
          .get("content-type")
          ?.toLowerCase()
          .includes("application/json")
      )
        throw new Error(`tts http ${response.status}`);
      const result = JSON.parse(
        (await readBoundedResponse(response, MAX_METADATA_BYTES)).toString(
          "utf8",
        ),
      );
      const match =
        typeof result?.audio_url === "string"
          ? /^\/v1\/audio\/([0-9a-f-]{36})\.wav$/iu.exec(result.audio_url)
          : null;
      if (
        result?.engine !== "f5_thai" ||
        result?.fallback_used !== false ||
        result?.format !== "wav" ||
        result?.sample_rate !== 24000 ||
        !Number.isSafeInteger(result?.duration_ms) ||
        result.duration_ms < 1 ||
        result.duration_ms > 60_000 ||
        !match ||
        !AUDIO_ID.test(match[1])
      )
        throw new Error("tts response failed the F5 WAV contract");

      audioId = match[1];
      const audioResponse = await fetch(`${baseUrl}/v1/audio/${audioId}.wav`, {
        headers: {
          Authorization: `Bearer ${this.authToken}`,
          Accept: "audio/wav",
        },
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(30_000)])
          : AbortSignal.timeout(30_000),
      });
      if (
        !audioResponse.ok ||
        !audioResponse.headers
          .get("content-type")
          ?.toLowerCase()
          .startsWith("audio/wav")
      )
        throw new Error("tts audio fetch failed its response contract");
      const bytes = await readBoundedResponse(audioResponse, MAX_AUDIO_BYTES);
      if (
        bytes.length < 44 ||
        bytes.length > MAX_AUDIO_BYTES ||
        bytes.toString("ascii", 0, 4) !== "RIFF" ||
        bytes.toString("ascii", 8, 12) !== "WAVE" ||
        bytes.readUInt32LE(24) !== 24000
      )
        throw new Error("tts returned an invalid 24 kHz WAV");
      return {
        bytes,
        mime: "audio/wav",
        sampleRate: 24000,
        durationMs: result.duration_ms,
        chunkIndex: index,
      };
    } catch (error) {
      if (signal?.aborted || error?.name === "AbortError") {
        throw new ValidationError("RUN_CANCELLED", "TTS synthesis cancelled.");
      }
      throw new ValidationError(
        "AUDIO_UNAVAILABLE",
        "Local F5 speech synthesis failed.",
      );
    } finally {
      if (audioId) {
        try {
          await fetch(`${baseUrl}/v1/audio/${audioId}.wav`, {
            method: "DELETE",
            headers: { Authorization: `Bearer ${this.authToken}` },
            signal: AbortSignal.timeout(2_000),
          });
        } catch {
          // TTS service's in-memory TTL performs fallback cleanup.
        }
      }
    }
  }
}
