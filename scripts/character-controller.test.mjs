import assert from "node:assert/strict";
import test from "node:test";

import {
  EMOTION_VISUALS,
  MOTION_GROUPS,
  clampIntensity,
  clampPriority,
  resolveEmotion,
  resolveMotion,
  resolveSpeakingMotion,
  runWithRequestThinking,
} from "../apps/client/src/app/character/character-controller.policy.mjs";

const availableGroups = Object.values(MOTION_GROUPS).filter((group) =>
  [
    "Idle",
    "Sleep",
    "Nod",
    "Thinking",
    "ThinkingChin",
    "HappyBounce",
    "LookAway",
    "TalkSoft",
    "Surprised",
  ].includes(group),
);

test("emotion mapping uses only allow-listed model visuals", () => {
  for (const emotion of [
    "neutral",
    "happy",
    "excited",
    "thinking",
    "annoyed",
    "sleepy",
  ]) {
    const resolved = resolveEmotion(emotion);
    assert.equal(resolved.fallback, false);
    if (resolved.visual.expression) {
      assert.equal(resolved.visual.expression, "03_angry");
    }
    if (resolved.visual.motion) {
      const motion = resolveMotion(resolved.visual.motion, availableGroups);
      assert.equal(motion.fallback, false);
      assert.ok(motion.group);
    }
  }
  assert.equal(Object.keys(EMOTION_VISUALS).length, 6);
});

test("unsupported emotions resolve to neutral instead of an unknown asset", () => {
  const resolved = resolveEmotion("sad");
  assert.equal(resolved.emotion, "neutral");
  assert.equal(resolved.fallback, true);
  assert.deepEqual(resolved.visual, EMOTION_VISUALS.neutral);
});

test("motion names are allow-listed and unknown names fall back to idle", () => {
  assert.deepEqual(resolveMotion("cheer", availableGroups), {
    group: "HappyBounce",
    fallback: false,
  });
  assert.deepEqual(resolveMotion("Nod", availableGroups), {
    group: "Nod",
    fallback: false,
  });
  assert.deepEqual(resolveMotion("external-url", availableGroups), {
    group: "Idle",
    fallback: true,
  });
});

test("motion priority and intensity are clamped to their supported ranges", () => {
  assert.equal(clampPriority(-9), 1);
  assert.equal(clampPriority(99), 3);
  assert.equal(clampPriority(Number.NaN), 2);
  assert.equal(clampIntensity(-0.5), 0);
  assert.equal(clampIntensity(4), 1);
  assert.equal(clampIntensity(Number.NaN), 1);
});

test("speaking motions restore the current state and interrupt TalkSoft on finish", () => {
  assert.deepEqual(resolveSpeakingMotion(true, "happy"), {
    name: "talk",
    priority: 2,
  });
  assert.deepEqual(resolveSpeakingMotion(false, "neutral"), {
    name: "idle",
    priority: 3,
  });
  assert.deepEqual(resolveSpeakingMotion(false, "sleepy"), {
    name: "sleep",
    priority: 3,
  });
});

test("request thinking state resets after success, rejection, and timeout", async () => {
  const emotions = [];
  let emotion = "happy";
  const getEmotion = () => emotion;
  const setEmotion = async (next) => {
    emotion = next;
    emotions.push(next);
  };

  assert.equal(
    await runWithRequestThinking(
      async () => {
        assert.equal(emotion, "thinking");
        return "ok";
      },
      getEmotion,
      setEmotion,
    ),
    "ok",
  );
  assert.equal(emotion, "happy");

  await assert.rejects(
    runWithRequestThinking(
      async () => {
        throw new Error("request timeout");
      },
      getEmotion,
      setEmotion,
    ),
    /request timeout/u,
  );
  assert.equal(emotion, "happy");
  assert.deepEqual(emotions, ["thinking", "happy", "thinking", "happy"]);
});
