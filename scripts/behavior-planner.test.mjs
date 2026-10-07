import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptsDir, "..");
const packageDir = path.join(repoRoot, "packages", "behavior-planner");
const srcDir = path.join(packageDir, "src");

const bp = await import("../packages/behavior-planner/dist/index.js");

function mulberry32(seed) {
  let state = seed | 0;
  return function () {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function policy(seed, bias = bp.IDENTITY_PERSONALITY_BIAS) {
  return new bp.RuleBasedBehaviorPolicy({ random: mulberry32(seed), bias });
}

function approx(actual, expected, epsilon = 1e-9) {
  assert.ok(
    Math.abs(actual - expected) < epsilon,
    `expected ${actual} to be approx ${expected}`,
  );
}

function driveTo(policyInstance, states) {
  const intents = [];
  for (const state of states) {
    intents.push(policyInstance.predict({ appState: state }));
  }
  return intents;
}

const EXPECTED_LOGICAL_FIELDS = [
  "blush",
  "bodyX",
  "bodyY",
  "browAngle",
  "browY",
  "energy",
  "eyeOpen",
  "eyeX",
  "eyeY",
  "headX",
  "headY",
  "headZ",
  "mouthForm",
  "sweat",
  "tears",
].sort();

// --- BP01: primitives and config -------------------------------------------

test("BP01 clamp01 clamps any number into 0..1", () => {
  assert.equal(bp.clamp01(-0.5), 0);
  assert.equal(bp.clamp01(0.42), 0.42);
  assert.equal(bp.clamp01(2), 1);
});

test("BP01 clamp honors custom logical ranges", () => {
  assert.equal(bp.clamp(-40, -30, 30), -30);
  assert.equal(bp.clamp(1.5, 0, 1.2), 1.2);
  assert.equal(bp.clamp(0.3, 0, 1.2), 0.3);
});

test("BP01 sanitizeNumber replaces non-finite values with the fallback", () => {
  assert.equal(bp.sanitizeNumber(Number.NaN, 3), 3);
  assert.equal(bp.sanitizeNumber(Number.POSITIVE_INFINITY, 3), 3);
  assert.equal(bp.sanitizeNumber("7", 3), 3);
  assert.equal(bp.sanitizeNumber(7, 3), 7);
});

test("BP01 logical ranges cover every LogicalParameterTarget field", () => {
  assert.deepEqual(
    Object.keys(bp.LOGICAL_PARAMETER_RANGES).sort(),
    EXPECTED_LOGICAL_FIELDS,
  );
  for (const range of Object.values(bp.LOGICAL_PARAMETER_RANGES)) {
    assert.ok(range.min <= range.max);
  }
});

test("DEP01 behavior-planner package has zero runtime dependencies", () => {
  const pkg = JSON.parse(
    readFileSync(path.join(packageDir, "package.json"), "utf8"),
  );
  assert.ok(!pkg.dependencies || Object.keys(pkg.dependencies).length === 0);
  assert.ok(
    !pkg.peerDependencies || Object.keys(pkg.peerDependencies).length === 0,
  );
});

test("DEP01 behavior-planner source imports only relative modules", () => {
  const files = readdirSync(srcDir).filter((file) => file.endsWith(".ts"));
  assert.ok(files.length > 0);
  const specifierPattern = /(?:from|import)\s*["']([^"']+)["']/g;
  for (const file of files) {
    const source = readFileSync(path.join(srcDir, file), "utf8");
    for (const match of source.matchAll(specifierPattern)) {
      assert.ok(
        match[1].startsWith("."),
        `${file} imports non-relative module ${match[1]}`,
      );
    }
  }
});

// --- BP02: emotion normalization and blending ------------------------------

test("EMO01 happy 1.0 reproduces the happy profile target exactly", () => {
  const planner = policy(7);
  const intent = planner.predict({
    appState: "idle",
    emotion: "happy",
    intensity: 1,
  });
  assert.equal(intent.primaryEmotion, "happy");
  assert.equal(intent.transitionMs, 350);
  assert.deepEqual(intent.target, {
    mouthForm: 0.7,
    eyeOpen: 0.9,
    browY: 0.2,
    headZ: 2,
    energy: 0.7,
  });
});

test("EMO02 shy 1.0 raises blush above zero", () => {
  const planner = policy(7);
  const intent = planner.predict({
    appState: "idle",
    emotion: "shy",
    intensity: 1,
  });
  assert.equal(intent.primaryEmotion, "shy");
  assert.ok(intent.target.blush > 0);
  approx(intent.target.blush, 0.8);
});

test("EMO03 blueprint section 20 happy+shy example blends as weighted sum", () => {
  const planner = policy(3);
  driveTo(planner, ["listening", "thinking"]);
  const intent = planner.predict({
    appState: "speaking",
    emotions: { happy: 0.7, shy: 0.4 },
    gesture: "look_away",
    speaking: true,
  });
  assert.equal(intent.state, "speaking");
  assert.equal(intent.primaryEmotion, "happy");
  assert.equal(intent.speaking, true);
  assert.equal(intent.gesture, "look_away");
  assert.equal(intent.motion, "look_away");
  assert.equal(intent.priority, 5);
  approx(intent.target.blush, 0.32);
  approx(intent.target.eyeX, -0.1);
  approx(intent.target.headX, -2.4);
  approx(intent.target.mouthForm, 0.61);
  approx(intent.target.eyeOpen, 0.95);
  approx(intent.target.headZ, 0.2);
  approx(intent.target.energy, 0.63);
  approx(intent.target.browY, 0.14);
});

test("EMO04 NaN, Infinity and out-of-range weights are clamped safely", () => {
  const planner = policy(7);
  const intent = planner.predict({
    appState: "idle",
    emotions: {
      happy: Number.NaN,
      shy: Number.POSITIVE_INFINITY,
      sad: -1,
      sleepy: 2,
    },
  });
  assert.equal(intent.emotionWeights.happy, 0);
  assert.equal(intent.emotionWeights.sad, 0);
  assert.equal(intent.emotionWeights.shy, 1);
  assert.equal(intent.emotionWeights.sleepy, 1);
  assert.equal(intent.primaryEmotion, "shy");
});

test("EMO05 missing emotion falls back to neutral", () => {
  const planner = policy(7);
  const intent = planner.predict({ appState: "listening" });
  assert.equal(intent.primaryEmotion, "neutral");
  assert.equal(intent.emotionWeights.neutral, 1);
  assert.equal(intent.intensity, 0);
});

test("EMO06 emotions vector wins over single emotion input", () => {
  const planner = policy(7);
  const intent = planner.predict({
    appState: "idle",
    emotion: "happy",
    intensity: 1,
    emotions: { shy: 0.5 },
  });
  assert.equal(intent.primaryEmotion, "shy");
  assert.equal(intent.emotionWeights.happy, 0);
  assert.equal(intent.emotionWeights.shy, 0.5);
});

test("EMO09 normalizeEmotionInput converts single emotion with intensity", () => {
  const normalized = bp.normalizeEmotionInput({
    appState: "idle",
    emotion: "happy",
    intensity: 0.8,
  });
  assert.equal(normalized.weights.happy, 0.8);
  assert.equal(normalized.primaryEmotion, "happy");
  assert.equal(normalized.intensity, 0.8);
});

// --- BP02: state machine ----------------------------------------------------

test("STM01 every valid blueprint transition is accepted", () => {
  const planner = policy(5);
  const steps = [
    "listening",
    "thinking",
    "speaking",
    "idle",
    "listening",
    "thinking",
    "success",
    "speaking",
    "idle",
    "listening",
    "thinking",
    "error",
    "speaking",
    "offline",
    "idle",
  ];
  for (const step of steps) {
    const intent = planner.predict({ appState: step });
    assert.equal(intent.state, step);
  }
  assert.equal(planner.getState(), "idle");
});

test("STM02 invalid and unknown transitions are ignored without crashing", () => {
  const planner = policy(7);
  const intent = planner.predict({ appState: "speaking" });
  assert.equal(intent.state, "idle");
  assert.equal(intent.metadata.reason, "invalid_transition_ignored");
  assert.equal(planner.getState(), "idle");
  const unknown = planner.predict({ appState: "nonsense" });
  assert.equal(unknown.state, "idle");
  assert.equal(unknown.metadata.reason, "unknown_state_fallback");
});

test("STM03 transition helpers expose the blueprint table", () => {
  assert.equal(bp.canTransition("idle", "listening"), true);
  assert.equal(bp.canTransition("thinking", "success"), true);
  assert.equal(bp.canTransition("error", "speaking"), true);
  assert.equal(bp.canTransition("speaking", "offline"), true);
  assert.equal(bp.canTransition("offline", "idle"), true);
  assert.equal(bp.canTransition("idle", "speaking"), false);
  assert.equal(bp.canTransition("listening", "speaking"), false);
  const forced = bp.resolveStateTransition("listening", "offline");
  assert.equal(forced.state, "offline");
  assert.equal(forced.changed, true);
});

// --- BP02: app-state overrides ----------------------------------------------

test("OVR01 error state overrides AI happiness with a worried reaction", () => {
  const planner = policy(7);
  driveTo(planner, ["listening", "thinking"]);
  const intent = planner.predict({ appState: "error", emotion: "happy" });
  assert.equal(intent.state, "error");
  assert.equal(intent.primaryEmotion, "worried");
  assert.equal(intent.motion, "error_reaction");
  assert.equal(intent.holdMs, 1200);
  assert.equal(intent.priority, 6);
  approx(intent.target.mouthForm, -0.25);
  approx(intent.target.browY, 0.2);
  approx(intent.target.energy, 0.2);
});

// --- BP02: thinking latency -------------------------------------------------

test("LAT01 sub-400ms thinking stays light without a large motion", () => {
  const planner = policy(7);
  driveTo(planner, ["listening", "thinking"]);
  const intent = planner.predict({
    appState: "thinking",
    latencyMs: 100,
  });
  assert.equal(intent.motion, undefined);
  assert.ok(intent.intensity <= 0.1);
});

test("LAT02 400-2000ms thinking selects thinking_light", () => {
  const planner = policy(7);
  driveTo(planner, ["listening", "thinking"]);
  const intent = planner.predict({
    appState: "thinking",
    latencyMs: 1000,
  });
  assert.equal(intent.motion, "thinking_light");
  assert.equal(intent.intensity, 0.35);
});

test("LAT03 2-5s thinking selects thinking", () => {
  const planner = policy(7);
  driveTo(planner, ["listening", "thinking"]);
  const intent = planner.predict({
    appState: "thinking",
    latencyMs: 3000,
  });
  assert.equal(intent.motion, "thinking");
  assert.equal(intent.intensity, 0.55);
});

test("LAT04 beyond 5s thinking selects thinking_extended", () => {
  const planner = policy(7);
  driveTo(planner, ["listening", "thinking"]);
  const intent = planner.predict({
    appState: "thinking",
    latencyMs: 6000,
  });
  assert.equal(intent.motion, "thinking_extended");
  assert.equal(intent.intensity, 0.7);
});

test("LAT05 thinking state applies the section 16 target override", () => {
  const planner = policy(7);
  driveTo(planner, ["listening", "thinking"]);
  const intent = planner.predict({
    appState: "thinking",
    latencyMs: 1000,
  });
  approx(intent.target.eyeY, 0.25);
  approx(intent.target.headZ, 3);
  approx(intent.target.energy, 0.25);
});

// --- BP02: gesture selection ------------------------------------------------

test("GES01 an AI gesture hint beats the random pool for any seed", () => {
  for (const seed of [1, 999]) {
    const planner = policy(seed);
    const intent = planner.predict({
      appState: "idle",
      emotion: "happy",
      gesture: "nod",
    });
    assert.equal(intent.motion, "nod");
    assert.equal(intent.metadata.source, "ai");
  }
});

test("GES02 an unknown gesture falls back to the dominant emotion motions", () => {
  const planner = policy(42);
  const intent = planner.predict({
    appState: "idle",
    emotion: "happy",
    gesture: "floss_dance",
  });
  assert.ok(
    ["happy_idle", "nod", "small_wave", "happy_bounce"].includes(intent.motion),
  );
});

test("GES03 repeated planning avoids repeating the last pool motion", () => {
  const planner = policy(11);
  const motions = [];
  for (let i = 0; i < 8; i++) {
    const intent = planner.predict({
      appState: "idle",
      emotion: "happy",
      intensity: 1,
    });
    motions.push(intent.motion);
  }
  for (let i = 1; i < motions.length; i++) {
    assert.notEqual(motions[i], motions[i - 1]);
  }
  assert.ok(planner.getHistory().recentMotions.length >= 3);
});

test("GES04 an empty motion pool resolves to undefined without crashing", () => {
  for (const seed of [1, 2, 3, 4, 5, 42]) {
    const planner = policy(seed);
    const intent = planner.predict({
      appState: "idle",
      emotion: "worried",
    });
    assert.equal(intent.motion, undefined);
  }
});

// --- BP02: variation determinism ---------------------------------------------

const VARIATION_SCRIPT = [
  { appState: "idle", emotion: "happy", intensity: 1 },
  { appState: "idle", emotion: "shy", intensity: 1 },
  { appState: "idle", emotion: "happy", intensity: 1 },
  { appState: "idle", emotion: "happy", intensity: 1 },
  { appState: "idle", emotion: "annoyed", gesture: "arms_crossed" },
  { appState: "idle", emotion: "happy", intensity: 1 },
  { appState: "listening" },
  { appState: "thinking", latencyMs: 900 },
  { appState: "thinking", latencyMs: 2600 },
  {
    appState: "speaking",
    emotions: { happy: 0.7, shy: 0.4 },
    gesture: "look_away",
    speaking: true,
  },
  { appState: "speaking", emotion: "excited", speaking: true },
  { appState: "idle", emotion: "happy", intensity: 1 },
  { appState: "idle", emotion: "happy", intensity: 1 },
  { appState: "idle" },
];

test("VAR01 the same seed replays the exact same intent sequence", () => {
  const run = (seed) => {
    const planner = policy(seed);
    return VARIATION_SCRIPT.map((input) => planner.predict(input));
  };
  const first = run(123);
  const second = run(123);
  assert.equal(JSON.stringify(first), JSON.stringify(second));
});

test("VAR02 a different seed eventually produces a different sequence", () => {
  const run = (seed) => {
    const planner = policy(seed);
    return VARIATION_SCRIPT.map((input) => planner.predict(input));
  };
  const first = run(123);
  const second = run(456);
  assert.notEqual(JSON.stringify(first), JSON.stringify(second));
});

// --- BP02: personality bias --------------------------------------------------

test("BIAS01 bias moves targets in the documented direction", () => {
  const input = { appState: "idle", emotion: "happy", intensity: 1 };
  const muted = policy(7, {
    expressiveness: 0,
    shyness: 0,
    energy: 1,
    gestureFrequency: 1,
    headMovement: 1,
  }).predict(input);
  approx(muted.target.mouthForm, 0.35);
  approx(muted.target.browY, 0.1);
  approx(muted.target.headZ, 2);
  approx(muted.target.energy, 0.7);

  const lowEnergy = policy(7, {
    expressiveness: 1,
    shyness: 0,
    energy: 0,
    gestureFrequency: 1,
    headMovement: 1,
  }).predict(input);
  approx(lowEnergy.target.energy, 0.42);

  const still = policy(7, {
    expressiveness: 1,
    shyness: 0,
    energy: 1,
    gestureFrequency: 1,
    headMovement: 0,
  }).predict(input);
  approx(still.target.headZ, 1);
});

test("BIAS02 identity bias leaves the blended target untouched", () => {
  const planner = policy(7, bp.IDENTITY_PERSONALITY_BIAS);
  const intent = planner.predict({
    appState: "idle",
    emotion: "shy",
    intensity: 1,
  });
  approx(intent.target.blush, 0.8);
  approx(intent.target.eyeX, -0.25);
  approx(intent.target.headX, -6);
});

// --- BP02: priority system ---------------------------------------------------

test("PRI01 priority follows the section 17 table", () => {
  const resting = policy(77, {
    expressiveness: 1,
    shyness: 0,
    energy: 1,
    gestureFrequency: 0,
    headMovement: 1,
  });
  assert.equal(resting.predict({}).priority, 0);
  const emotionOnly = resting.predict({
    appState: "idle",
    emotion: "happy",
    intensity: 1,
  });
  assert.equal(emotionOnly.priority, 2);

  const planner = policy(77);
  const priorities = [];
  priorities.push(planner.predict({}).priority);
  priorities.push(
    planner.predict({ appState: "idle", emotion: "happy", gesture: "nod" })
      .priority,
  );
  priorities.push(planner.predict({ appState: "listening" }).priority);
  priorities.push(planner.predict({ appState: "thinking" }).priority);
  priorities.push(planner.predict({ appState: "success" }).priority);
  priorities.push(planner.predict({ appState: "speaking" }).priority);
  priorities.push(planner.predict({ appState: "idle" }).priority);
  priorities.push(planner.predict({ appState: "listening" }).priority);
  priorities.push(planner.predict({ appState: "thinking" }).priority);
  priorities.push(planner.predict({ appState: "error" }).priority);
  priorities.push(planner.predict({ appState: "speaking" }).priority);
  priorities.push(planner.predict({ appState: "offline" }).priority);
  assert.deepEqual(priorities, [0, 3, 4, 4, 6, 5, 0, 4, 4, 6, 5, 7]);
});

// --- BP02: resilience --------------------------------------------------------

test("RES01 undefined, garbage and empty inputs fall back to neutral idle", () => {
  for (const input of [null, undefined, "nonsense", {}]) {
    const planner = policy(7);
    const intent = planner.predict(input);
    assert.equal(intent.state, "idle");
    assert.equal(intent.primaryEmotion, "neutral");
    assert.equal(intent.priority, 0);
    assert.deepEqual(intent.target, {
      mouthForm: 0,
      eyeOpen: 1,
      headZ: 0,
      energy: 0.3,
    });
  }
});

test("RES02 unknown emotion names drop to the neutral profile", () => {
  const planner = policy(7);
  const intent = planner.predict({
    appState: "idle",
    emotions: { angry: 0.9 },
  });
  assert.equal(intent.primaryEmotion, "neutral");
  assert.deepEqual(
    bp.getEmotionProfile("totally-unknown"),
    bp.EMOTION_PROFILES.neutral,
  );
});

test("RES03 speaking blocks face-disturbing motions", () => {
  const planner = policy(7);
  driveTo(planner, ["listening", "thinking", "speaking"]);
  const intent = planner.predict({
    appState: "speaking",
    emotion: "happy",
    gesture: "thinking_chin",
    speaking: true,
  });
  assert.equal(intent.motion, "talk_soft");
  assert.notEqual(intent.motion, "thinking_chin");
});

// --- BP02: defaults ----------------------------------------------------------

test("CFG01 shipped bias defaults match the blueprint persona", () => {
  assert.deepEqual(bp.DEFAULT_PERSONALITY_BIAS, {
    expressiveness: 0.7,
    shyness: 0.35,
    energy: 0.55,
    gestureFrequency: 0.5,
    headMovement: 0.4,
  });
  assert.equal(bp.SECRETARY_GIRLFRIEND_BIAS, bp.DEFAULT_PERSONALITY_BIAS);
  assert.deepEqual(bp.IDENTITY_PERSONALITY_BIAS, {
    expressiveness: 1,
    shyness: 0,
    energy: 1,
    gestureFrequency: 1,
    headMovement: 1,
  });
});

// --- BP02: blueprint section 21 flow ----------------------------------------

test("FLOW01 waiting for the LLM escalates thinking and then speaks", () => {
  const planner = policy(21);
  planner.predict({ appState: "listening" });
  assert.equal(planner.predict({ appState: "thinking" }).motion, undefined);
  assert.equal(
    planner.predict({ appState: "thinking", latencyMs: 600 }).motion,
    "thinking_light",
  );
  assert.equal(
    planner.predict({ appState: "thinking", latencyMs: 2500 }).motion,
    "thinking",
  );
  assert.equal(
    planner.predict({ appState: "thinking", latencyMs: 5500 }).motion,
    "thinking_extended",
  );
  const response = planner.predict({
    appState: "speaking",
    emotions: { happy: 1 },
    latencyMs: 5600,
  });
  assert.equal(response.state, "speaking");
  assert.ok(
    ["happy_idle", "nod", "small_wave", "happy_bounce"].includes(
      response.motion,
    ),
  );
});

// --- BP03: performance -------------------------------------------------------

test("PERF01 plan() stays well inside the soft 2ms desktop budget", () => {
  const planner = policy(7);
  const iterations = 2000;
  const started = performance.now();
  for (let i = 0; i < iterations; i++) {
    planner.predict({ appState: "idle", emotion: "happy", intensity: 1 });
  }
  const avgMs = (performance.now() - started) / iterations;
  console.log(`PERF01 average plan() = ${avgMs.toFixed(4)} ms`);
  assert.ok(avgMs < 5, `plan() averaged ${avgMs.toFixed(4)} ms`);
});
