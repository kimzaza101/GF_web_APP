import assert from "node:assert/strict";
import test from "node:test";
import { createGatewayApp, createSpeechProvider } from "../src/app.mjs";
import { loadConfig } from "../src/config.mjs";
import { buildMemoryEmbeddingModelKey } from "../src/rev4/memory-embedding-profile.mjs";
import { LiveModelProvider } from "../src/rev4/live-model-provider.mjs";
import { LiveSpeechProvider } from "../src/rev4/live-speech-provider.mjs";

test("production factory builds with Audio disabled and no speech provider", () => {
  const config = loadConfig({});

  assert.equal(config.audioEnabled, false);
  assert.equal(createSpeechProvider(config), undefined);
  assert.doesNotThrow(() => createGatewayApp(config));
});

test("production factory keeps Audio disabled when TTS credentials are present", () => {
  const config = loadConfig({
    LOCAL_AUDIO_ENABLED: "false",
    LOCAL_TTS_AUTH_TOKEN: "fixture-only-tts-token",
  });

  assert.equal(config.audioEnabled, false);
  assert.equal(createSpeechProvider(config), undefined);
  assert.doesNotThrow(() => createGatewayApp(config));
});

test("production factory selects the live TTS provider when Audio is enabled", () => {
  const config = loadConfig({
    LOCAL_AUDIO_ENABLED: "true",
    LOCAL_TTS_AUTH_TOKEN: "fixture-only-tts-token",
  });

  assert.equal(config.audioEnabled, true);
  assert.ok(createSpeechProvider(config) instanceof LiveSpeechProvider);
  assert.doesNotThrow(() => createGatewayApp(config));
});

test("Audio enabled without a TTS token is rejected before factory startup", () => {
  assert.throws(
    () => loadConfig({ LOCAL_AUDIO_ENABLED: "true" }),
    /LOCAL_AUDIO_ENABLED requires LOCAL_TTS_AUTH_TOKEN/,
  );
});

test("invalid Memory embedding config is rejected before factory startup", () => {
  assert.throws(
    () =>
      loadConfig({
        AI_VECTOR_MEMORY_ENABLED: "true",
        AI_MEMORY_MIN_SIMILARITY: "0.35",
      }),
    /AI_VECTOR_MEMORY_ENABLED requires EMBEDDING_MODEL_DIGEST/,
  );
});

test("factory rejects an unsupported direct Memory profile instead of using an implicit dimension", () => {
  const config = loadConfig({});
  config.vectorMemoryEnabled = true;
  config.memoryEmbeddingModelKey = "unknown-profile";

  assert.throws(
    () => createGatewayApp(config),
    /Vector Memory requires a digest-pinned supported 512D or legacy 768D embedding profile/u,
  );
});

test("LiveModelProvider does not substitute a default dimension for an unknown Memory profile", async () => {
  const provider = new LiveModelProvider({
    memoryEmbeddingModelKey: "unknown-profile",
  });

  assert.equal(provider.memoryEmbeddingDimensions, null);
  await assert.rejects(
    provider.embed({ text: "search memory", purpose: "query" }),
    (error) => error.code === "MEMORY_UNAVAILABLE",
  );
});

test("production factory starts with the configured 512D Memory profile", () => {
  const digest = "ab".repeat(32);
  const config = loadConfig({
    AI_VECTOR_MEMORY_ENABLED: "true",
    AI_MEMORY_MIN_SIMILARITY: "0.35",
    EMBEDDING_MODEL_DIGEST: digest,
    AI_MEMORY_EMBEDDING_MODEL_KEY: buildMemoryEmbeddingModelKey(
      "embeddinggemma:latest",
      digest,
    ),
  });

  assert.doesNotThrow(() => createGatewayApp(config));
});
