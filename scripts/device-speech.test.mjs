import assert from "node:assert/strict";
import test from "node:test";
import {
  DEVICE_SPEECH_LANG,
  DEVICE_SPEECH_MAX_CHUNK,
  classifySpeechError,
  prepareSpeechText,
  speechChunks,
  splitSpeechText,
  syntheticSpeechLevel,
} from "../apps/client/src/app/audio/device-speech.mjs";

test("device speech defaults to Thai", () => {
  assert.equal(DEVICE_SPEECH_LANG, "th-TH");
});

test("prepareSpeechText drops markup, links, code and emoji", () => {
  assert.equal(
    prepareSpeechText(
      "**สวัสดี** ครับ 😊\n\n```js\nconsole.log(1)\n```\nดู [ปฏิทิน](https://x.test/cal) หรือ https://a.test/b `ok`",
    ),
    "สวัสดี ครับ\nดู ปฏิทิน หรือ ok",
  );
  assert.equal(prepareSpeechText(""), "");
  assert.equal(prepareSpeechText(undefined), "");
});

test("splitSpeechText keeps lines apart and packs words up to the limit", () => {
  assert.deepEqual(splitSpeechText("aa bb cc\ndd", 5), ["aa bb", "cc", "dd"]);
  assert.deepEqual(splitSpeechText("abcdefghij k", 4), [
    "abcd",
    "efgh",
    "ij k",
  ]);
  assert.deepEqual(splitSpeechText("", 5), []);
});

test("speechChunks never exceeds the chunk limit for long Thai replies", () => {
  const reply = "วันนี้คุณมีประชุมสามรายการ ".repeat(40);
  const chunks = speechChunks(reply);
  assert.ok(chunks.length > 1);
  for (const chunk of chunks) {
    assert.ok(chunk.length <= DEVICE_SPEECH_MAX_CHUNK, chunk);
    assert.ok(chunk.trim().length > 0);
  }
  assert.equal(chunks.join(" "), reply.trim());
  assert.deepEqual(speechChunks("😊 **  **"), []);
});

test("synthetic lip-sync level opens and closes the mouth while speaking", () => {
  // Same dead zone (0.03) and sensitivity (2.5) as LipSyncService defaults.
  const mouth = (ms) => {
    const raw = syntheticSpeechLevel(ms);
    return raw < 0.03 ? 0 : Math.min(1, (raw - 0.03) * 2.5);
  };
  const samples = Array.from({ length: 120 }, (_, i) => mouth(i * 16));
  assert.ok(Math.max(...samples) > 0.4, "mouth opens");
  assert.ok(Math.min(...samples) < 0.05, "mouth closes between syllables");
  for (const value of samples) assert.ok(value >= 0 && value <= 1);
  assert.equal(syntheticSpeechLevel(-5), syntheticSpeechLevel(0));
});

test("classifySpeechError maps Web Speech and Android errors", () => {
  assert.equal(classifySpeechError({ error: "not-allowed" }), "blocked");
  assert.equal(classifySpeechError({ error: "interrupted" }), "cancelled");
  assert.equal(classifySpeechError({ error: "canceled" }), "cancelled");
  assert.equal(
    classifySpeechError({ error: "language-unavailable" }),
    "unsupported-language",
  );
  assert.equal(
    classifySpeechError(new Error("This language is not supported.")),
    "unsupported-language",
  );
  assert.equal(
    classifySpeechError(new Error("Failed to read text.")),
    "failed",
  );
  assert.equal(classifySpeechError(undefined), "failed");
});
