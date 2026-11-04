export type SpeechErrorKind =
  "blocked" | "cancelled" | "unsupported-language" | "failed";

export declare const DEVICE_SPEECH_LANG: string;
export declare const DEVICE_SPEECH_MAX_CHUNK: number;

export declare function prepareSpeechText(value: string): string;
export declare function splitSpeechText(value: string, max?: number): string[];
export declare function speechChunks(value: string, max?: number): string[];
export declare function syntheticSpeechLevel(elapsedMs: number): number;
export declare function classifySpeechError(error: unknown): SpeechErrorKind;
