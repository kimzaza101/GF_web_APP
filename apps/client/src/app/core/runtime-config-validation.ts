import type { RuntimeConfig } from "./runtime-config";

const REQUIRED_STRING_FIELDS = [
  "apiBaseUrl",
  "supabaseUrl",
  "supabasePublishableKey",
  "webAuthRedirectUrl",
  "nativeAuthRedirectUrl",
] as const;

export function parseRuntimeConfig(value: unknown): RuntimeConfig {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Client runtime config must be an object.");
  }
  const config = value as Record<string, unknown>;
  for (const key of REQUIRED_STRING_FIELDS) {
    const field = config[key];
    if (typeof field !== "string" || !field.trim()) {
      throw new Error(`Client runtime config field ${key} is invalid.`);
    }
  }
  const backend = config["systemDataBackend"];
  if (backend !== "supabase" && backend !== "local") {
    throw new Error(
      "Client runtime config systemDataBackend must be supabase or local.",
    );
  }
  if (typeof config["systemMemoryEnabled"] !== "boolean") {
    throw new Error(
      "Client runtime config systemMemoryEnabled must be a boolean.",
    );
  }
  if (typeof config["systemFileStorageEnabled"] !== "boolean") {
    throw new Error(
      "Client runtime config systemFileStorageEnabled must be a boolean.",
    );
  }
  if (typeof config["systemDocumentRagEnabled"] !== "boolean") {
    throw new Error(
      "Client runtime config systemDocumentRagEnabled must be a boolean.",
    );
  }
  if (typeof config["systemAudioEnabled"] !== "boolean") {
    throw new Error(
      "Client runtime config systemAudioEnabled must be a boolean.",
    );
  }
  if (typeof config["remoteRelayEnabled"] !== "boolean") {
    throw new Error(
      "Client runtime config remoteRelayEnabled must be a boolean.",
    );
  }
  if (typeof config["publicSignupEnabled"] !== "boolean") {
    throw new Error(
      "Client runtime config publicSignupEnabled must be a boolean.",
    );
  }
  return config as unknown as RuntimeConfig;
}
