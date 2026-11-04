import assert from "node:assert/strict";
import test from "node:test";
import {
  extractAutomaticMemoryCandidate,
  extractExplicitMemoryRequest,
  preferenceMemoryKey,
  validateAutomaticMemoryCandidate,
} from "@secretary/contracts";
import { createMemoryClaimGuard } from "../infra/home-ai-gateway/src/rev4/response-policy.mjs";
import { memoryNoteFor } from "../apps/client/src/app/pages/memory-note.mjs";

test("explicit memory requests match the ways the owner actually asks", () => {
  for (const [text, value] of [
    ["จำไว้ว่า ฉันชอบผัดไท", "ฉันชอบผัดไท"],
    ["ช่วยจำไว้หน่อยนะ ฉันชอบกาแฟดำไม่ใส่น้ำตาล", "ฉันชอบกาแฟดำไม่ใส่น้ำตาล"],
    ["จำว่าฉันแพ้กุ้ง", "ฉันแพ้กุ้ง"],
    ["ช่วยจำด้วยนะคะว่า ประชุมทีมทุกวันจันทร์", "ประชุมทีมทุกวันจันทร์"],
    ["อย่าลืมว่า แม่ชอบดอกมะลิ", "แม่ชอบดอกมะลิ"],
    ["บันทึกความจำว่า รหัสห้องคือ A1", "รหัสห้องคือ A1"],
    ["Remember that I prefer tea", "I prefer tea"],
    ["please remember: my desk is 4F", "my desk is 4F"],
  ]) {
    assert.equal(extractExplicitMemoryRequest(text), value, text);
  }
});

test("questions and ordinary chat are not save requests", () => {
  for (const text of [
    "จำได้ไหมว่าฉันชอบอะไร",
    "ฉันชอบอะไรบ้าง",
    "อย่าลืมซื้อนม",
    "ความจำของฉันมีอะไรบ้าง",
    "remembering is hard",
    "จำไว้ว่า",
  ]) {
    assert.equal(extractExplicitMemoryRequest(text), null, text);
  }
});

test("automatic capture ignores questions about preferences", () => {
  const ids = {
    conversationId: "10000000-0000-4000-8000-000000000001",
    messageId: "10000000-0000-4000-8000-000000000002",
    runId: "10000000-0000-4000-8000-000000000003",
    referenceNow: "2026-11-04T12:00:00.000Z",
  };
  for (const text of [
    "ฉันชอบอะไรบ้าง",
    "ฉันชอบกาแฟแบบไหนนะ",
    "ฉันชอบผัดไทไหม",
  ]) {
    assert.equal(extractAutomaticMemoryCandidate({ ...ids, text }), null, text);
  }
  const candidate = extractAutomaticMemoryCandidate({
    ...ids,
    text: "ฉันชอบกินผัดไท",
  });
  assert.equal(candidate.key, "preference:กินผัดไท");
  assert.equal(
    validateAutomaticMemoryCandidate(candidate, "ฉันชอบกินผัดไท"),
    "accepted",
  );
  assert.equal(
    validateAutomaticMemoryCandidate(
      { ...candidate, value: "ฉันชอบอะไร", evidence: "ฉันชอบอะไร" },
      "ฉันชอบอะไร",
    ),
    "unsupported_evidence",
  );
  assert.equal(
    validateAutomaticMemoryCandidate(
      { ...candidate, key: "preference.like" },
      "ฉันชอบกินผัดไท",
    ),
    "unsupported_evidence",
  );
});

test("each liked thing has its own key; a dislike replaces the like", () => {
  assert.notEqual(
    preferenceMemoryKey("ฉันชอบผัดไท"),
    preferenceMemoryKey("ฉันชอบกาแฟดำ"),
  );
  assert.equal(
    preferenceMemoryKey("ฉันไม่ชอบผัดไท"),
    preferenceMemoryKey("ฉันชอบผัดไท"),
  );
  assert.equal(preferenceMemoryKey("I like Tea"), "preference:tea");
});

test("memory claim guard drops unconfirmed 'I remembered' sentences", () => {
  for (const sentence of [
    "รับทราบค่ะ จดจำไว้แล้วว่าคุณชอบทานผัดไทนะคะ",
    "ฉันบันทึกไว้เรียบร้อยแล้วว่าคุณชอบกาแฟดำ ",
    "ฉันจะจำไว้ว่าคุณชอบผัดไท",
    "ครั้งหน้าฉันจะได้ไม่ลืมค่ะ",
    "I'll remember that.",
  ]) {
    // A reply that is only a claim becomes a neutral acknowledgement.
    assert.match(
      createMemoryClaimGuard(false)(sentence),
      /^รับทราบค่ะ\s*$/u,
      sentence,
    );
  }
  // After other text, the claim is dropped (no "รับทราบค่ะรับทราบค่ะ").
  const streamed = createMemoryClaimGuard(false);
  assert.equal(
    ["รับทราบค่ะ ", "จดจำไว้แล้วว่าคุณชอบผัดไทนะคะ", " มีอะไรให้ช่วยอีกไหมคะ?"]
      .map(streamed)
      .join(""),
    "รับทราบค่ะ  มีอะไรให้ช่วยอีกไหมคะ?",
  );
  const guard = createMemoryClaimGuard(false);
  for (const sentence of [
    "คุณชอบดื่มกาแฟดำแบบไม่ใส่น้ำตาลค่ะ",
    "ยังบันทึกความจำไม่สำเร็จ ลองใหม่ได้นะคะ",
    "อย่าลืมดื่มน้ำนะคะ",
  ]) {
    assert.equal(guard(sentence), sentence);
  }
  const confirmed = createMemoryClaimGuard(true);
  assert.equal(
    confirmed("จำไว้แล้วค่ะว่าคุณชอบผัดไท"),
    "จำไว้แล้วค่ะว่าคุณชอบผัดไท",
  );
});

test("chat chip comes only from the System receipt", () => {
  assert.deepEqual(memoryNoteFor({ action: "stored", value: "ฉันชอบผัดไท" }), {
    ok: true,
    text: "บันทึกความจำแล้ว: ฉันชอบผัดไท",
  });
  assert.equal(memoryNoteFor({ action: "updated" }).ok, true);
  assert.deepEqual(memoryNoteFor({ action: "failed" }), {
    ok: false,
    text: "บันทึกความจำไม่สำเร็จ ลองใหม่อีกครั้ง",
  });
  assert.equal(
    memoryNoteFor({ action: "failed", reason: "sensitive_data" }).ok,
    false,
  );
  assert.match(
    memoryNoteFor({ action: "failed", reason: "sensitive_data" }).text,
    /ข้อมูลอ่อนไหว/u,
  );
  assert.equal(memoryNoteFor({ action: "ignored", reason: "duplicate" }), null);
  assert.equal(memoryNoteFor(null), null);
});
