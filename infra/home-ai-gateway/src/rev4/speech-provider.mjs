/**
 * SpeechProvider & FakeSpeechProvider
 * Phase C0 Draft
 *
 * Implements sentence-level TTS synthesis abstraction.
 */

import { ValidationError } from "./contracts.mjs";

export class SpeechProvider {
  async synthesizeSentence() {
    throw new Error("synthesizeSentence not implemented");
  }
}

export class FakeSpeechProvider extends SpeechProvider {
  constructor(options = {}) {
    super();
    this.options = options;
  }

  async synthesizeSentence({ text, index, signal = null }) {
    if (signal?.aborted) {
      throw new ValidationError("RUN_CANCELLED", "TTS synthesis cancelled.");
    }

    if (this.options.shouldFailWith) {
      throw new ValidationError(
        this.options.shouldFailWith,
        "Simulated TTS failure.",
      );
    }

    if (this.options.synthesisDelayMs) {
      await new Promise((resolve) =>
        setTimeout(resolve, this.options.synthesisDelayMs),
      );
    }

    if (signal?.aborted) {
      throw new ValidationError(
        "RUN_CANCELLED",
        "TTS synthesis cancelled during processing.",
      );
    }

    const durationMs = Math.max(100, (text?.length || 10) * 60);
    const sampleRate = 24000;
    const numSamples = Math.floor((durationMs / 1000) * sampleRate);
    const byteLength = numSamples * 2;

    // Create minimal valid 44-byte WAV header + silence
    const buffer = Buffer.alloc(44 + byteLength);
    buffer.write("RIFF", 0);
    buffer.writeUInt32LE(36 + byteLength, 4);
    buffer.write("WAVE", 8);
    buffer.write("fmt ", 12);
    buffer.writeUInt32LE(16, 16); // Subchunk1Size (16 for PCM)
    buffer.writeUInt16LE(1, 20); // AudioFormat (1 for PCM)
    buffer.writeUInt16LE(1, 22); // NumChannels (1 mono)
    buffer.writeUInt32LE(sampleRate, 24); // SampleRate
    buffer.writeUInt32LE(sampleRate * 2, 28); // ByteRate
    buffer.writeUInt16LE(2, 32); // BlockAlign
    buffer.writeUInt16LE(16, 34); // BitsPerSample
    buffer.write("data", 36);
    buffer.writeUInt32LE(byteLength, 40);

    return {
      bytes: buffer,
      mime: "audio/wav",
      sampleRate,
      durationMs,
      chunkIndex: index,
    };
  }
}
