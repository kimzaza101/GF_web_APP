import assert from "node:assert/strict";
import test from "node:test";
import { classifyChatInterruptCommand } from "../apps/client/src/app/core/chat-interrupt.mjs";

test("client recognizes the Gateway stop and cancel phrases", () => {
  for (const phrase of ["stop", "please stop", "cancel", "ยกเลิก", "หยุด"]) {
    assert.equal(classifyChatInterruptCommand(phrase), "stop", phrase);
  }
});

test("client recognizes mute phrases without treating normal messages as controls", () => {
  for (const phrase of [
    "mute",
    "please mute",
    "เงียบ",
    "ปิดเสียง",
    "ปิดเสียงหน่อย",
  ]) {
    assert.equal(classifyChatInterruptCommand(phrase), "mute", phrase);
  }

  for (const phrase of ["hello", "วันนี้มีงานอะไรบ้าง", "อย่าหยุดนะ"]) {
    assert.equal(classifyChatInterruptCommand(phrase), null, phrase);
  }
});
