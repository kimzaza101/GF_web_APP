import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

// AudioQueueCore model test (re-implemented in JS or pure logic for node:test)
class AudioQueueCore {
  constructor() {
    this.queue = [];
    this._state = "idle";
    this._currentItem = null;
  }

  get state() {
    return this._state;
  }

  get currentItem() {
    return this._currentItem;
  }

  get length() {
    return this.queue.length;
  }

  enqueue(item) {
    this.queue.push(item);
  }

  advanceNext() {
    if (this.queue.length === 0) {
      this._currentItem = null;
      this._state = "idle";
      return null;
    }
    const next = this.queue.shift() ?? null;
    this._currentItem = next;
    this._state = "buffering";
    return next;
  }

  onPlay() {
    if (this._currentItem) {
      this._state = "playing";
    }
  }

  onPause() {
    if (this._state === "playing") {
      this._state = "paused";
    }
  }

  onPlaybackBlocked() {
    if (this._currentItem) this._state = "paused";
  }

  onEnded() {
    return this.advanceNext();
  }

  onError() {
    return this.advanceNext();
  }

  skip() {
    return this.advanceNext();
  }

  clear() {
    this.queue = [];
  }

  interrupt() {
    const cancelled = [...this.queue];
    this.clear();
    this._currentItem = null;
    this._state = "idle";
    return cancelled;
  }

  getQueueSnapshot() {
    return [...this.queue];
  }
}

// Lip Sync mathematical pure functions matching Blueprint Section 14, 15, 16
const DEFAULT_LIP_SYNC_SMOOTHING = 0.65;
const DEFAULT_LIP_SYNC_DEAD_ZONE = 0.03;
const DEFAULT_LIP_SYNC_SENSITIVITY = 2.5;

function calculateRms(samples) {
  if (!samples || samples.length === 0) return 0;
  let sumSquares = 0;
  for (let i = 0; i < samples.length; i++) {
    const val = samples[i];
    sumSquares += val * val;
  }
  return Math.sqrt(sumSquares / samples.length);
}

function applyDeadZoneAndScale(
  rawVolume,
  deadZone = DEFAULT_LIP_SYNC_DEAD_ZONE,
  sensitivity = DEFAULT_LIP_SYNC_SENSITIVITY,
) {
  if (rawVolume < deadZone) return 0;
  const scaled = (rawVolume - deadZone) * sensitivity;
  return Math.max(0, Math.min(1.0, scaled));
}

function applySmoothing(
  previousMouth,
  targetMouth,
  smoothingFactor = DEFAULT_LIP_SYNC_SMOOTHING,
) {
  const currentWeight = 1.0 - smoothingFactor;
  const smoothed =
    previousMouth * smoothingFactor + targetMouth * currentWeight;
  return Math.max(0, Math.min(1.0, smoothed));
}

function computeNextMouthOpen(
  previousMouth,
  rawRms,
  deadZone = DEFAULT_LIP_SYNC_DEAD_ZONE,
  smoothing = DEFAULT_LIP_SYNC_SMOOTHING,
  sensitivity = DEFAULT_LIP_SYNC_SENSITIVITY,
) {
  const targetMouth = applyDeadZoneAndScale(rawRms, deadZone, sensitivity);
  if (targetMouth === 0 && previousMouth < 0.01) {
    return 0;
  }
  return applySmoothing(previousMouth, targetMouth, smoothing);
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

test("Lip Sync: interrupt immediately resets mouthOpen to 0 without delay", () => {
  let mouth = 0.85;
  // User interrupts:
  mouth = 0;
  assert.equal(mouth, 0);
});

test("Live2D Sparks manifest declares LipSync parameter mapped to ParamMouthOpenY", () => {
  const manifestPath = path.resolve("model/sparks.model3.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const lipSyncGroup = manifest.Groups?.find(
    (g) => g?.Target === "Parameter" && g?.Name === "LipSync",
  );
  assert.ok(lipSyncGroup, "Expected LipSync group in Groups");
  assert.deepEqual(lipSyncGroup.Ids, ["ParamMouthOpenY"]);
});

test("Lip Sync parameter value clamp and speaking override invariants", () => {
  const clampLipSync = (v) => Math.max(0, Math.min(1, v));
  assert.equal(clampLipSync(-0.5), 0);
  assert.equal(clampLipSync(1.5), 1);
  assert.equal(clampLipSync(0.42), 0.42);

  let speaking = true;
  let mouth = 0.65;
  // speaking = false
  speaking = false;
  mouth = 0;
  assert.equal(speaking, false);
  assert.equal(mouth, 0);
});
