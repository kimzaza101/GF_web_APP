import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import test from "node:test";
import ts from "typescript";
import { pathToFileURL } from "node:url";

const injectionKey = Symbol.for("w08-audio-test-injections");
const corePath = path.resolve("apps/client/src/app/audio/audio-queue-core.ts");
const queueServicePath = path.resolve(
  "apps/client/src/app/audio/audio-queue.service.ts",
);
const lipSyncPath = path.resolve(
  "apps/client/src/app/audio/lip-sync.service.ts",
);
const mathPath = path.resolve("apps/client/src/app/audio/lip-sync-math.ts");
const coreUrl = pathToFileURL(corePath).href;
const queueServiceUrl = pathToFileURL(queueServicePath).href;
const lipSyncUrl = pathToFileURL(lipSyncPath).href;
const mathUrl = pathToFileURL(mathPath).href;
const sourceFiles = new Map([
  [coreUrl, corePath],
  [queueServiceUrl, queueServicePath],
  [lipSyncUrl, lipSyncPath],
  [mathUrl, mathPath],
]);
const angularMockUrl = "w08-audio-test:angular-core";
const angularMockSource = `
export const Injectable = () => (target) => target;
export function signal(initialValue) {
  let value = initialValue;
  const read = () => value;
  read.set = (nextValue) => { value = nextValue; };
  return read;
}
export function inject(token) {
  const values = globalThis[Symbol.for("w08-audio-test-injections")];
  if (!values || !Object.hasOwn(values, token.name)) {
    throw new Error("Missing test injection: " + token.name);
  }
  return values[token.name];
}
`;

const sourceImports = new Map([
  [`${queueServiceUrl}\0./audio-queue-core`, coreUrl],
  [`${queueServiceUrl}\0./lip-sync.service`, lipSyncUrl],
  [`${lipSyncUrl}\0./lip-sync-math`, mathUrl],
]);

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      specifier === "@angular/core" &&
      [queueServiceUrl, lipSyncUrl].includes(context.parentURL)
    ) {
      return { url: angularMockUrl, shortCircuit: true };
    }
    const sourceUrl = sourceImports.get(`${context.parentURL}\0${specifier}`);
    if (sourceUrl) return { url: sourceUrl, shortCircuit: true };
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === angularMockUrl) {
      return {
        format: "module",
        source: angularMockSource,
        shortCircuit: true,
      };
    }
    const filePath = sourceFiles.get(url);
    if (filePath) {
      const source = fs.readFileSync(filePath, "utf8");
      const output = ts.transpileModule(source, {
        compilerOptions: {
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.ESNext,
          experimentalDecorators: true,
        },
        fileName: filePath,
      });
      return {
        format: "module",
        source: output.outputText,
        shortCircuit: true,
      };
    }
    return nextLoad(url, context);
  },
});

const [
  { AudioQueueCore },
  { AudioQueueService },
  { LipSyncService },
  { calculateRms, applyDeadZoneAndScale, applySmoothing, computeNextMouthOpen },
] = await Promise.all([
  import(coreUrl),
  import(queueServiceUrl),
  import(lipSyncUrl),
  import(mathUrl),
]);

function restoreGlobal(name, descriptor) {
  if (descriptor) Object.defineProperty(globalThis, name, descriptor);
  else delete globalThis[name];
}

class FakeAudio {
  static playImplementation = () => Promise.resolve();

  constructor() {
    this.listeners = new Map();
    this.currentTime = 0;
    this.preload = "";
    this.src = "";
  }

  addEventListener(type, listener) {
    const listeners = this.listeners.get(type) ?? new Set();
    listeners.add(listener);
    this.listeners.set(type, listeners);
  }

  removeEventListener(type, listener) {
    this.listeners.get(type)?.delete(listener);
  }

  load() {}

  pause() {}

  play() {
    return FakeAudio.playImplementation(this);
  }

  dispatch(type) {
    for (const listener of [...(this.listeners.get(type) ?? [])]) {
      listener.call(this, { type, target: this, currentTarget: this });
    }
  }
}

// --- Audio Queue Tests ---

test("AudioQueue maintains strict FIFO chunk ordering", () => {
  const queue = new AudioQueueCore();
  queue.enqueue({ id: "chunk-0", url: "/v1/audio/0.wav", text: "สวัสดีครับ" });
  queue.enqueue({
    id: "chunk-1",
    url: "/v1/audio/1.wav",
    text: "ประโยคที่สอง",
  });
  queue.enqueue({
    id: "chunk-2",
    url: "/v1/audio/2.wav",
    text: "ประโยคที่สาม",
  });

  assert.equal(queue.length, 3);
  assert.equal(queue.state, "idle");

  const first = queue.advanceNext();
  assert.equal(first.id, "chunk-0");
  assert.equal(queue.state, "buffering");
  assert.equal(queue.length, 2);

  queue.onPlay();
  assert.equal(queue.state, "playing");

  const second = queue.onEnded();
  assert.equal(second.id, "chunk-1");
  assert.equal(queue.length, 1);

  const third = queue.onEnded();
  assert.equal(third.id, "chunk-2");
  assert.equal(queue.length, 0);

  const ended = queue.onEnded();
  assert.equal(ended, null);
  assert.equal(queue.state, "idle");
  assert.equal(queue.currentItem, null);
});

test("AudioQueue pause and resume lifecycle", () => {
  const queue = new AudioQueueCore();
  queue.enqueue({ id: "chunk-0", url: "/v1/audio/0.wav" });
  queue.advanceNext();
  queue.onPlay();
  assert.equal(queue.state, "playing");

  queue.onPause();
  assert.equal(queue.state, "paused");

  queue.onPlay();
  assert.equal(queue.state, "playing");
});

test("AudioQueue keeps the current chunk when browser blocks autoplay", () => {
  const queue = new AudioQueueCore();
  queue.enqueue({ id: "chunk-0", url: "/v1/audio/0.wav" });
  queue.enqueue({ id: "chunk-1", url: "/v1/audio/1.wav" });
  queue.advanceNext();

  queue.onPlaybackBlocked();
  assert.equal(queue.state, "paused");
  assert.equal(queue.currentItem.id, "chunk-0");
  assert.equal(queue.length, 1);

  queue.onPlay();
  assert.equal(queue.state, "playing");
});

test("AudioQueue interrupt policy clears queue and resets state to idle immediately", () => {
  const queue = new AudioQueueCore();
  queue.enqueue({ id: "chunk-0", url: "/v1/audio/0.wav" });
  queue.enqueue({ id: "chunk-1", url: "/v1/audio/1.wav" });
  queue.enqueue({ id: "chunk-2", url: "/v1/audio/2.wav" });

  queue.advanceNext();
  queue.onPlay();

  const cancelled = queue.interrupt();
  assert.equal(cancelled.length, 2);
  assert.equal(queue.length, 0);
  assert.equal(queue.state, "idle");
  assert.equal(queue.currentItem, null);
});

test("AudioQueue playback error gracefully recovers without hanging speaking state", () => {
  const queue = new AudioQueueCore();
  queue.enqueue({ id: "broken-chunk", url: "/v1/audio/invalid.wav" });
  queue.enqueue({ id: "good-chunk", url: "/v1/audio/good.wav" });

  queue.advanceNext();
  assert.equal(queue.currentItem.id, "broken-chunk");

  // Error occurs during playback
  const next = queue.onError();
  assert.equal(next.id, "good-chunk");
  assert.equal(queue.currentItem.id, "good-chunk");
});

test("AudioQueueService retries an autoplay-blocked chunk after a user gesture", async (t) => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const originalAudio = Object.getOwnPropertyDescriptor(globalThis, "Audio");
  let startCalls = 0;
  let interruptCalls = 0;
  const lipSync = {
    attachAudioElement: () => undefined,
    start: () => {
      startCalls += 1;
    },
    stop: () => undefined,
    interrupt: () => {
      interruptCalls += 1;
    },
  };
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {},
  });
  Object.defineProperty(globalThis, "Audio", {
    configurable: true,
    value: FakeAudio,
  });
  globalThis[injectionKey] = { LipSyncService: lipSync };
  const lifecycle = { service: null };
  FakeAudio.playImplementation = () =>
    Promise.reject(new DOMException("autoplay blocked", "NotAllowedError"));
  t.after(() => {
    lifecycle.service?.ngOnDestroy();
    delete globalThis[injectionKey];
    FakeAudio.playImplementation = () => Promise.resolve();
    restoreGlobal("Audio", originalAudio);
    restoreGlobal("window", originalWindow);
  });

  const service = new AudioQueueService();
  lifecycle.service = service;
  service.enqueue({
    id: "blocked-chunk",
    url: "/audio/blocked.wav",
    text: "เสียงทดสอบ",
  });
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(service.state(), "paused");
  assert.equal(service.currentItem()?.id, "blocked-chunk");
  assert.equal(service.queueLength(), 0);

  FakeAudio.playImplementation = () => Promise.resolve();
  await service.play();

  assert.equal(service.state(), "playing");
  assert.equal(service.currentItem()?.id, "blocked-chunk");
  assert.equal(startCalls, 1);

  service.interrupt();
  assert.equal(service.state(), "idle");
  assert.equal(service.currentItem(), null);
  assert.equal(interruptCalls, 1);
});

test("AudioQueueService ignores a stale play rejection after interrupt", async (t) => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const originalAudio = Object.getOwnPropertyDescriptor(globalThis, "Audio");
  const lipSync = {
    attachAudioElement: () => undefined,
    start: () => undefined,
    stop: () => undefined,
    interrupt: () => undefined,
  };
  let rejectOldPlayback;
  let resolveCurrentPlayback;
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {},
  });
  Object.defineProperty(globalThis, "Audio", {
    configurable: true,
    value: FakeAudio,
  });
  globalThis[injectionKey] = { LipSyncService: lipSync };
  FakeAudio.playImplementation = (audio) => {
    if (audio.src === "/audio/old.wav") {
      return new Promise((_, reject) => {
        rejectOldPlayback = reject;
      });
    }
    if (audio.src === "/audio/current.wav") {
      return new Promise((resolve) => {
        resolveCurrentPlayback = resolve;
      });
    }
    return Promise.resolve();
  };
  const lifecycle = { service: null };
  t.after(() => {
    lifecycle.service?.ngOnDestroy();
    delete globalThis[injectionKey];
    FakeAudio.playImplementation = () => Promise.resolve();
    restoreGlobal("Audio", originalAudio);
    restoreGlobal("window", originalWindow);
  });

  const service = new AudioQueueService();
  lifecycle.service = service;
  service.enqueue({ id: "old", url: "/audio/old.wav" });
  assert.equal(typeof rejectOldPlayback, "function");

  service.interrupt();
  service.enqueue({ id: "current", url: "/audio/current.wav" });
  service.enqueue({ id: "next", url: "/audio/next.wav" });
  assert.equal(service.currentItem()?.id, "current");

  rejectOldPlayback(new Error("late failure from interrupted playback"));
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(service.currentItem()?.id, "current");
  assert.equal(service.queueLength(), 1);
  resolveCurrentPlayback?.();
  service.interrupt();
});

test("AudioQueueService ignores media events from a retired playback after interrupt", async (t) => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const originalAudio = Object.getOwnPropertyDescriptor(globalThis, "Audio");
  const lipSync = {
    attachAudioElement: () => undefined,
    start: () => undefined,
    stop: () => undefined,
    interrupt: () => undefined,
  };
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {},
  });
  Object.defineProperty(globalThis, "Audio", {
    configurable: true,
    value: FakeAudio,
  });
  globalThis[injectionKey] = { LipSyncService: lipSync };
  FakeAudio.playImplementation = () => Promise.resolve();
  const lifecycle = { service: null };
  t.after(() => {
    lifecycle.service?.ngOnDestroy();
    delete globalThis[injectionKey];
    FakeAudio.playImplementation = () => Promise.resolve();
    restoreGlobal("Audio", originalAudio);
    restoreGlobal("window", originalWindow);
  });

  const service = new AudioQueueService();
  lifecycle.service = service;
  service.enqueue({ id: "old", url: "/audio/old.wav" });
  service.enqueue({ id: "old-next", url: "/audio/old-next.wav" });
  const retiredAudio = service.audioElement;

  service.interrupt();
  service.enqueue({ id: "current", url: "/audio/current.wav" });
  service.enqueue({ id: "current-next", url: "/audio/current-next.wav" });
  const currentAudio = service.audioElement;
  assert.notEqual(currentAudio, retiredAudio);
  assert.equal(service.currentItem()?.id, "current");
  currentAudio.dispatch("playing");

  retiredAudio.dispatch("error");
  retiredAudio.dispatch("ended");
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(service.currentItem()?.id, "current");
  assert.equal(service.queueLength(), 1);
  assert.equal(service.state(), "playing");
  service.interrupt();
});

test("AudioQueueService keeps a paused chunk when its pending play attempt rejects", async (t) => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const originalAudio = Object.getOwnPropertyDescriptor(globalThis, "Audio");
  const lipSync = {
    attachAudioElement: () => undefined,
    start: () => undefined,
    stop: () => undefined,
    interrupt: () => undefined,
  };
  let rejectPendingPlayback;
  let playCalls = 0;
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {},
  });
  Object.defineProperty(globalThis, "Audio", {
    configurable: true,
    value: FakeAudio,
  });
  globalThis[injectionKey] = { LipSyncService: lipSync };
  FakeAudio.playImplementation = () => {
    playCalls += 1;
    if (playCalls === 1) {
      return Promise.reject(
        new DOMException("autoplay blocked", "NotAllowedError"),
      );
    }
    if (playCalls === 2) {
      return new Promise((_, reject) => {
        rejectPendingPlayback = reject;
      });
    }
    return Promise.resolve();
  };
  const lifecycle = { service: null };
  t.after(() => {
    lifecycle.service?.ngOnDestroy();
    delete globalThis[injectionKey];
    FakeAudio.playImplementation = () => Promise.resolve();
    restoreGlobal("Audio", originalAudio);
    restoreGlobal("window", originalWindow);
  });

  const service = new AudioQueueService();
  lifecycle.service = service;
  service.enqueue({ id: "paused", url: "/audio/paused.wav" });
  service.enqueue({ id: "next", url: "/audio/next.wav" });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(service.state(), "paused");

  const resume = service.play();
  assert.equal(service.state(), "playing");
  service.pause();
  rejectPendingPlayback(new Error("late failure after pause"));
  await resume;

  assert.equal(service.state(), "paused");
  assert.equal(service.currentItem()?.id, "paused");
  assert.equal(service.queueLength(), 1);

  await service.play();
  assert.equal(service.currentItem()?.id, "paused");
  assert.equal(service.queueLength(), 1);
  service.interrupt();
});

// --- Lip Sync Tests ---

test("Lip Sync: silence produces mouthOpen = 0 (Dead Zone)", () => {
  const silentSamples = new Float32Array(512).fill(0);
  const rms = calculateRms(silentSamples);
  assert.equal(rms, 0);

  const mouth = computeNextMouthOpen(0, rms);
  assert.equal(mouth, 0);

  // Near silence below deadZone (0.02 < 0.03)
  const lowNoise = 0.02;
  const mouthLow = computeNextMouthOpen(0, lowNoise);
  assert.equal(mouthLow, 0);
});

test("Lip Sync: speech audio produces mouthOpen > 0", () => {
  const speechSamples = new Float32Array(512).map(
    (_, i) => Math.sin((2 * Math.PI * i) / 32) * 0.4,
  );
  const rms = calculateRms(speechSamples);
  assert.ok(rms > 0.03, `expected RMS > 0.03, got ${rms}`);

  const mouth = computeNextMouthOpen(0, rms);
  assert.ok(mouth > 0, `expected mouthOpen > 0, got ${mouth}`);
  assert.ok(mouth <= 1.0, `expected mouthOpen <= 1.0, got ${mouth}`);
});

test("Lip Sync: output is strictly clamped to [0.0, 1.0]", () => {
  // Ultra loud signal
  const loudRms = 1.5;
  const target = applyDeadZoneAndScale(loudRms);
  assert.equal(target, 1.0);

  const mouth = computeNextMouthOpen(0, loudRms);
  assert.ok(mouth <= 1.0);
  assert.ok(mouth >= 0.0);
});

test("Lip Sync: smoothing formula applies previous * 0.65 + current * 0.35", () => {
  const previous = 0.8;
  const target = 0.2;
  const smoothed = applySmoothing(previous, target, 0.65);
  const expected = 0.8 * 0.65 + 0.2 * 0.35; // 0.52 + 0.07 = 0.59

  assert.ok(
    Math.abs(smoothed - expected) < 1e-6,
    `expected ${expected}, got ${smoothed}`,
  );
});

test("LipSyncService interrupt immediately closes the mouth and emits a zero frame", () => {
  const lipSync = new LipSyncService();
  const frames = [];
  lipSync.onFrame((frame) => frames.push(frame));
  lipSync.mouthOpen.set(0.85);

  lipSync.interrupt();

  assert.equal(lipSync.mouthOpen(), 0);
  assert.equal(frames.at(-1).mouthOpen, 0);
});

test("measured Thai speech amplitude visibly opens Sparks while silence closes it", () => {
  let mouth = 0;
  for (let frame = 0; frame < 10; frame++) {
    mouth = computeNextMouthOpen(mouth, 0.12);
  }
  assert.ok(
    mouth >= 0.6,
    `normal speech should use the mouth range, got ${mouth}`,
  );
  assert.ok(mouth <= 1);
  for (let frame = 0; frame < 30; frame++) {
    mouth = computeNextMouthOpen(mouth, 0);
  }
  assert.equal(mouth, 0);
});

test("Sparks LipSync drives the mouth in the supplied model's combined expression", () => {
  const manifestPath = path.resolve("model/sparks.model3.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const lipSyncGroup = manifest.Groups?.find(
    (g) => g?.Target === "Parameter" && g?.Name === "LipSync",
  );
  assert.ok(lipSyncGroup, "Expected LipSync group in Groups");
  const displayInfo = JSON.parse(
    fs.readFileSync("model/sparks.cdi3.json", "utf8"),
  );
  const activeMouthParameters = displayInfo.CombinedParameters.flat().filter(
    (id) => /^ParamMouthOpenY\d*$/u.test(id),
  );
  assert.ok(activeMouthParameters.length > 0);
  assert.deepEqual(lipSyncGroup.Ids, activeMouthParameters);
});
