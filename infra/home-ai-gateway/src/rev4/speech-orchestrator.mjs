/**
 * Speech Orchestrator
 * Phase C0 Draft
 *
 * Orchestrates sentence-level TTS synthesis and publishes resulting audio
 * via SystemPort to generate valid AudioChunk events.
 */

import crypto from "node:crypto";
import { ValidationError } from "./contracts.mjs";

export class SpeechOrchestrator {
  constructor(speechProvider, systemPort) {
    this.speechProvider = speechProvider;
    this.systemPort = systemPort;
  }

  async synthesizeAndPublish({
    sentence,
    chunkIndex,
    chunkId: requestedChunkId = null,
    coreInput,
    grant,
    signal = null,
  }) {
    if (signal?.aborted) {
      throw new ValidationError("RUN_CANCELLED", "Speech synthesis cancelled.");
    }

    const synthesis = await this.speechProvider.synthesizeSentence({
      text: sentence,
      index: chunkIndex,
      signal,
    });

    if (signal?.aborted) {
      throw new ValidationError(
        "RUN_CANCELLED",
        "Speech publication cancelled.",
      );
    }

    const chunkId = requestedChunkId || crypto.randomUUID();
    const metadata = {
      conversationId: coreInput.conversationId,
      messageId: coreInput.messageId,
      chunkId,
      chunkIndex,
      mime: synthesis.mime,
      sampleRate: synthesis.sampleRate,
      durationMs: synthesis.durationMs,
    };
    const audioObjectId = await this.systemPort.publishAudio(
      synthesis.bytes,
      metadata,
      grant,
      { signal },
    );

    return {
      audioObjectId,
      utteranceId: coreInput.messageId,
      chunkId,
      chunkIndex,
      mime: synthesis.mime,
      sampleRate: synthesis.sampleRate,
      durationMs: synthesis.durationMs,
    };
  }
}
