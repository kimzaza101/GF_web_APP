import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";

function createWav(marker = 0) {
  const bytes = Buffer.alloc(44);
  bytes.write("RIFF", 0, "ascii");
  bytes.writeUInt32LE(36, 4);
  bytes.write("WAVE", 8, "ascii");
  bytes.write("fmt ", 12, "ascii");
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(24000, 24);
  bytes.writeUInt32LE(48000, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36, "ascii");
  bytes.writeUInt32LE(0, 40);
  bytes[43] = marker;
  return bytes;
}

test("System audio publish enforces signed capability, order, replay, and session scope", async () => {
  const envNames = [
    "LOCAL_AUDIO_ENABLED",
    "LOCAL_TTS_AUTH_TOKEN",
    "REV4_GRANT_KEY_ID",
    "REV4_GRANT_PRIVATE_KEY_PEM_B64",
    "REV4_GRANT_PUBLIC_KEY_PEM_B64",
  ];
  const previous = Object.fromEntries(
    envNames.map((name) => [name, process.env[name]]),
  );
  process.env.LOCAL_AUDIO_ENABLED = "true";
  process.env.LOCAL_TTS_AUTH_TOKEN = "unit-test-token";
  const keys = crypto.generateKeyPairSync("ed25519");
  process.env.REV4_GRANT_KEY_ID = "test-audio-key";
  process.env.REV4_GRANT_PRIVATE_KEY_PEM_B64 = Buffer.from(
    keys.privateKey.export({ type: "pkcs8", format: "pem" }),
  ).toString("base64");
  process.env.REV4_GRANT_PUBLIC_KEY_PEM_B64 = Buffer.from(
    keys.publicKey.export({ type: "spki", format: "pem" }),
  ).toString("base64");

  try {
    const [
      { AudioCacheService },
      { Rev4SystemPortController },
      { signRev4RunGrant },
    ] = await Promise.all([
      import("../apps/api/dist/assistant-runtime/audio-cache.service.js"),
      import("../apps/api/dist/assistant-runtime/rev4-system-port.controller.js"),
      import("../apps/api/dist/assistant-runtime/rev4-grant-signature.js"),
    ]);
    const audioCache = new AudioCacheService();
    const sessionId = crypto.randomUUID();
    const run = {
      id: crypto.randomUUID(),
      ownerId: crypto.randomUUID(),
      deviceId: crypto.randomUUID(),
      conversationId: crypto.randomUUID(),
      userMessageId: crypto.randomUUID(),
      epoch: 1,
      state: "running",
    };
    const conversations = {
      getRun(ownerId, runId) {
        assert.equal(ownerId, run.ownerId);
        assert.equal(runId, run.id);
        return run;
      },
    };
    const runs = {
      getActiveSessionId: (runId) => (runId === run.id ? sessionId : undefined),
    };
    const controller = new Rev4SystemPortController(
      null,
      null,
      null,
      null,
      audioCache,
      conversations,
      runs,
      {
        isSessionActive: (activeSessionId, ownerId, deviceId) =>
          activeSessionId === sessionId &&
          ownerId === run.ownerId &&
          deviceId === run.deviceId,
      },
    );
    const issuedAt = new Date().toISOString();
    const grant = signRev4RunGrant({
      contractVersion: "r4-ipc/0.2",
      issuer: "rev4-system",
      audience: "rev4-ai-core",
      runId: run.id,
      requestId: crypto.randomUUID(),
      ownerId: run.ownerId,
      deviceId: run.deviceId,
      epoch: run.epoch,
      tools: ["audio.publish"],
      serviceScopes: ["audio.publish"],
      toolBudget: 1,
      issuedAt,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      jti: crypto.randomUUID(),
    });
    const makeRequest = (chunkIndex, wav, chunkId = crypto.randomUUID()) => ({
      conversationId: run.conversationId,
      messageId: run.userMessageId,
      chunkId,
      chunkIndex,
      mime: "audio/wav",
      sampleRate: 24000,
      durationMs: 500,
      audioBase64: wav.toString("base64"),
      grant,
    });

    const firstBody = makeRequest(0, createWav());
    const first = await controller.publishAudio(firstBody);
    const replay = await controller.publishAudio(firstBody);
    assert.deepEqual(replay, first);
    assert.ok(audioCache.get(first.audioObjectId, run.ownerId, sessionId));
    assert.equal(
      audioCache.get(first.audioObjectId, run.ownerId, crypto.randomUUID()),
      null,
    );

    await assert.rejects(
      controller.publishAudio(makeRequest(2, createWav(), crypto.randomUUID())),
      (error) => error.getStatus?.() === 409,
    );
    await assert.rejects(
      controller.publishAudio(
        makeRequest(0, createWav(1), crypto.randomUUID()),
      ),
      (error) => error.getStatus?.() === 409,
    );

    const second = await controller.publishAudio(
      makeRequest(1, createWav(2), crypto.randomUUID()),
    );
    assert.notEqual(second.audioObjectId, first.audioObjectId);

    const unauthorizedGrant = signRev4RunGrant({
      contractVersion: "r4-ipc/0.2",
      issuer: "rev4-system",
      audience: "rev4-ai-core",
      runId: run.id,
      requestId: crypto.randomUUID(),
      ownerId: run.ownerId,
      deviceId: run.deviceId,
      epoch: run.epoch,
      tools: [],
      serviceScopes: [],
      toolBudget: 1,
      issuedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      jti: crypto.randomUUID(),
    });
    await assert.rejects(
      controller.publishAudio({ ...firstBody, grant: unauthorizedGrant }),
      (error) => error.getStatus?.() === 400,
    );
  } finally {
    for (const name of envNames) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
  }
});

test("LiveSpeechProvider accepts only authenticated F5 WAV and never substitutes silence", async () => {
  const { LiveSpeechProvider } =
    await import("../infra/home-ai-gateway/src/rev4/live-speech-provider.mjs");
  const originalFetch = globalThis.fetch;
  const wav = createWav();
  const audioId = crypto.randomUUID();
  const requests = [];
  globalThis.fetch = async (url, init = {}) => {
    requests.push({ url: String(url), init });
    if (String(url).endsWith("/v1/tts")) {
      return new Response(
        JSON.stringify({
          engine: "f5_thai",
          fallback_used: false,
          format: "wav",
          sample_rate: 24000,
          duration_ms: 500,
          audio_url: `/v1/audio/${audioId}.wav`,
        }),
        { headers: { "content-type": "application/json" } },
      );
    }
    if (init.method === "DELETE") return new Response(null, { status: 204 });
    return new Response(wav, {
      headers: {
        "content-type": "audio/wav",
        "content-length": String(wav.length),
      },
    });
  };
  try {
    const provider = new LiveSpeechProvider({ authToken: "test-token" });
    const result = await provider.synthesizeSentence({
      text: "hello",
      index: 0,
    });
    assert.equal(result.sampleRate, 24000);
    assert.equal(result.mime, "audio/wav");
    assert.equal(result.bytes.toString("ascii", 0, 4), "RIFF");
    assert.equal(requests.length, 3);
    assert.ok(
      requests.every(
        ({ init }) => init.headers.Authorization === "Bearer test-token",
      ),
    );

    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          engine: "fake",
          fallback_used: true,
          format: "wav",
          sample_rate: 24000,
          duration_ms: 500,
          audio_url: `/v1/audio/${audioId}.wav`,
        }),
        { headers: { "content-type": "application/json" } },
      );
    await assert.rejects(
      provider.synthesizeSentence({ text: "hello", index: 0 }),
      (error) => error.code === "AUDIO_UNAVAILABLE",
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("LiveSpeechProvider maps an aborted TTS request to RUN_CANCELLED", async () => {
  const { LiveSpeechProvider } =
    await import("../infra/home-ai-gateway/src/rev4/live-speech-provider.mjs");
  const originalFetch = globalThis.fetch;
  let markFetchStarted;
  const fetchStarted = new Promise((resolve) => {
    markFetchStarted = resolve;
  });
  globalThis.fetch = async (_url, { signal }) => {
    markFetchStarted();
    return new Promise((_resolve, reject) => {
      signal.addEventListener(
        "abort",
        () => {
          const error = new Error("request aborted");
          error.name = "AbortError";
          reject(error);
        },
        { once: true },
      );
    });
  };

  try {
    const provider = new LiveSpeechProvider({ authToken: "test-token" });
    const controller = new AbortController();
    const synthesis = provider.synthesizeSentence({
      text: "hello",
      index: 0,
      signal: controller.signal,
    });
    await fetchStarted;
    controller.abort();

    await assert.rejects(synthesis, (error) => error.code === "RUN_CANCELLED");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("LiveSpeechProvider keeps a synthesis deadline when the caller supplies a signal", async (t) => {
  const { LiveSpeechProvider } =
    await import("../infra/home-ai-gateway/src/rev4/live-speech-provider.mjs");
  const originalFetch = globalThis.fetch;
  const originalTimeout = AbortSignal.timeout;
  const deadline = new AbortController();
  const caller = new AbortController();
  const budgets = [];
  AbortSignal.timeout = (ms) => {
    budgets.push(ms);
    return deadline.signal;
  };
  let started;
  const fetched = new Promise((resolve) => {
    started = resolve;
  });
  globalThis.fetch = async (_url, { signal }) => {
    assert.notEqual(signal, caller.signal);
    started();
    return new Promise((_, reject) =>
      signal.addEventListener("abort", () => reject(signal.reason), {
        once: true,
      }),
    );
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    AbortSignal.timeout = originalTimeout;
  });
  const result = new LiveSpeechProvider({
    authToken: "test-token",
  }).synthesizeSentence({ text: "test", index: 0, signal: caller.signal });
  const rejected = assert.rejects(
    result,
    (error) => error.code === "AUDIO_UNAVAILABLE",
  );
  await fetched;
  deadline.abort(new DOMException("Timed out", "TimeoutError"));
  await rejected;
  assert.deepEqual(budgets, [240_000]);
  assert.equal(caller.signal.aborted, false);
});
