/**
 * Pure helpers for on-device text-to-speech (Web Speech API on web,
 * Android TextToSpeech through Capacitor). No DOM access, so node:test can
 * import this file directly.
 */

export const DEVICE_SPEECH_LANG = "th-TH";

// Chrome stops long utterances after ~15 s, so speak short chunks in sequence.
export const DEVICE_SPEECH_MAX_CHUNK = 180;

/** Remove markup, links and emoji that a speech engine would read aloud. */
export function prepareSpeechText(value) {
  return (value || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\p{Extended_Pictographic}|️|‍/gu, "")
    .replace(/[*_#>|~]+/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n[\s]*/g, "\n")
    .trim();
}

/**
 * Split text into chunks of at most `max` characters. Lines are kept as
 * sentence boundaries; words (Thai phrases are space separated) are packed
 * greedily and only an over-long word is cut mid-word.
 */
export function splitSpeechText(value, max = DEVICE_SPEECH_MAX_CHUNK) {
  const chunks = [];
  for (const line of (value || "").split("\n")) {
    let current = "";
    for (let word of line.split(" ").filter(Boolean)) {
      while (word.length > max) {
        if (current) chunks.push(current);
        current = "";
        chunks.push(word.slice(0, max));
        word = word.slice(max);
      }
      if (!word) continue;
      if (current && current.length + 1 + word.length > max) {
        chunks.push(current);
        current = word;
      } else {
        current = current ? `${current} ${word}` : word;
      }
    }
    if (current) chunks.push(current);
  }
  return chunks;
}

export function speechChunks(value, max = DEVICE_SPEECH_MAX_CHUNK) {
  return splitSpeechText(prepareSpeechText(value), max);
}

/**
 * Stand-in for audio amplitude when the engine gives no audio buffer:
 * ~4 syllables per second with a slow phrase envelope, in the same RMS range
 * that LipSyncService's dead zone and sensitivity expect.
 */
export function syntheticSpeechLevel(elapsedMs) {
  const seconds = Math.max(0, elapsedMs) / 1000;
  const syllable = Math.abs(Math.sin(seconds * Math.PI * 4));
  const phrase = 0.75 + 0.25 * Math.sin(seconds * Math.PI * 0.9);
  return 0.03 + 0.3 * syllable * phrase;
}

/** Map Web Speech / Capacitor TextToSpeech failures to queue actions. */
export function classifySpeechError(error) {
  const code =
    error && typeof error === "object" && "error" in error
      ? String(error.error)
      : "";
  if (code === "not-allowed") return "blocked";
  if (code === "interrupted" || code === "canceled") return "cancelled";
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "";
  if (
    code === "language-unavailable" ||
    /language is not supported/i.test(message)
  ) {
    return "unsupported-language";
  }
  return "failed";
}
