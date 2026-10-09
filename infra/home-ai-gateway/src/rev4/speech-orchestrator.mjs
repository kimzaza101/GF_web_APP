/**
 * Speech Orchestrator
 * Phase C0 Draft
 *
 * Orchestrates sentence-level TTS synthesis and publishes resulting audio
 * via SystemPort to generate valid AudioChunk events.
 */

import { ValidationError } from "./contracts.mjs";

export class SpeechOrchestrator {
  constructor(speechProvider, systemPort) {
    this.speechProvider = speechProvider;
    this.systemPort = systemPort;
  }

  async synthesizeAndPublish({ sentence, chunkIndex, grant, signal = null }) {
    if (signal?.aborted) {
      throw new ValidationError("RUN_CANCELLED", "Speech synthesis cancelled.");
    }

    const synthesis = await this.speechProvider.synthesizeSentence({
      text: sentence,
      index: chunkIndex,
      signal,
    });

    if (signal?.aborted) {
      throw new ValidationError("RUN_CANCELLED", "Speech publication cancelled.");
    }

    const audioObjectId = await this.systemPort.publishAudio(
      synthesis.bytes,
      {
        mime: synthesis.mime,
        sampleRate: synthesis.sampleRate,
        durationMs: synthesis.durationMs,
        chunkIndex,
      },
      grant,
    );

    return {
      audioObjectId,
      chunkIndex,
      mime: synthesis.mime,
      sampleRate: synthesis.sampleRate,
      durationMs: synthesis.durationMs,
    };
  }
}
