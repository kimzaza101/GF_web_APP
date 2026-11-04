import type { PersonalMemoryAutoCandidate } from "./personal-memory.js";

const MAX_AUTO_MEMORY_CHARS = 200;
const AUTO_CONFIDENCE = 0.99;
const MAX_PREFERENCE_KEY_OBJECT_CHARS = 100;

// "จำไว้ว่า X", "ช่วยจำไว้หน่อยนะ X", "อย่าลืมว่า X", "remember that X".
// The prefix must end at ว่า, whitespace or punctuation so questions such as
// "จำได้ไหมว่า…" never count as a save request.
const EXPLICIT_MEMORY_REQUEST =
  /^\s*(?:(?:ช่วย|กรุณา)\s*)?(?:(?:จด)?จำ(?:\s*ไว้)?(?:\s*(?:ให้\s*)?(?:หน่อย|ด้วย))?|อย่าลืม|บันทึก(?:ความจำ|\s*ไว้)(?:\s*(?:ให้\s*)?(?:หน่อย|ด้วย))?)(?:\s*(?:นะ|น้า|นะคะ|นะครับ|ครับ|ค่ะ|คะ|จ้า))?(?:\s*ว่า\s*|[\s,:：]+)(.+)$|^\s*(?:please\s+)?remember(?:\s+that)?[\s,:]+(.+)$/isu;

const QUESTION_MARKER =
  /(?:[?？]|ไหม|มั้ย|หรือเปล่า|หรือไม่|หรือยัง|อะไร|ไหน|ยังไง|อย่างไร|เมื่อไ|ใคร|กี่)/u;

/**
 * The text to remember when the user explicitly asks the assistant to
 * remember something, or null. Shared by the System (grant issuance) and the
 * Gateway (write) so both sides agree on what counts as a request.
 */
export function extractExplicitMemoryRequest(text: string): string | null {
  if (typeof text !== "string" || text.length > 8192) return null;
  const match = EXPLICIT_MEMORY_REQUEST.exec(text);
  const value = (match?.[1] ?? match?.[2])?.trim();
  return value ? value.slice(0, 2048) : null;
}

/** True for a question ("ฉันชอบอะไรบ้าง"), which is never a durable fact. */
export function isMemoryQuestion(text: string): boolean {
  return QUESTION_MARKER.test(text);
}

/**
 * One key per liked/disliked thing, so "ฉันชอบผัดไท" no longer supersedes
 * "ฉันชอบกาแฟ" and "ฉันไม่ชอบผัดไท" supersedes "ฉันชอบผัดไท".
 */
export function preferenceMemoryKey(evidence: string): string | null {
  const normalized = normalizeMemoryEvidence(evidence);
  const object =
    /^(?:ฉัน|ผม|ดิฉัน|หนู|เรา)\s*(?:ไม่ชอบ|ชอบ|โปรดปราน)\s*(.+)$/u.exec(
      normalized,
    )?.[1] ??
    /^i\s+(?:dislike|don't\s+like|do\s+not\s+like|like|love|prefer)\s+(.+)$/u.exec(
      normalized,
    )?.[1];
  const trimmed = object?.trim().slice(0, MAX_PREFERENCE_KEY_OBJECT_CHARS);
  return trimmed ? `preference:${trimmed}` : null;
}

/** Deterministic fast path for explicit preference statements. */
export function extractAutomaticMemoryCandidate(options: {
  text: string;
  conversationId: string;
  messageId: string;
  runId: string;
  referenceNow: string;
}): PersonalMemoryAutoCandidate | null {
  const source = options.text.trim();
  if (!source || source.length > 8192) return null;

  if (isMemoryQuestion(source)) return null;

  const patterns = [
    /^(?:ฉัน|ผม|ดิฉัน|หนู|เรา)\s*(?:ชอบ|โปรดปราน)\s*[^.!?。！？\n]{1,160}/iu,
    /^(?:ฉัน|ผม|ดิฉัน|หนู|เรา)\s*ไม่ชอบ\s*[^.!?。！？\n]{1,160}/iu,
    /^I\s+(?:like|love|prefer)\s+[^.!?\n]{1,160}/iu,
    /^I\s+(?:dislike|don't\s+like|do\s+not\s+like)\s+[^.!?\n]{1,160}/iu,
  ];

  for (const pattern of patterns) {
    const match = pattern.exec(source);
    const evidence = match?.[0]?.trim();
    if (!evidence || evidence.length > MAX_AUTO_MEMORY_CHARS) continue;
    const key = preferenceMemoryKey(evidence);
    if (!key) continue;
    return {
      kind: "preference",
      key,
      value: evidence,
      evidence,
      confidence: AUTO_CONFIDENCE,
      source_conversation_id: options.conversationId,
      source_message_id: options.messageId,
      source_run_id: options.runId,
      valid_from: options.referenceNow,
    };
  }
  return null;
}

export type AutomaticMemoryPolicyReason =
  | "accepted"
  | "low_confidence"
  | "unsupported_evidence"
  | "sensitive_data"
  | "duplicate"
  | "pending_conflict"
  | "temporal_conflict"
  | "disabled";

export function validateAutomaticMemoryCandidate(
  candidate: PersonalMemoryAutoCandidate,
  sourceText: string,
): AutomaticMemoryPolicyReason {
  if (candidate.confidence < 0.9) return "low_confidence";
  if (
    containsSensitiveMemoryData(candidate.evidence) ||
    containsSensitiveMemoryData(sourceText)
  ) {
    return "sensitive_data";
  }
  const evidence = normalizeMemoryEvidence(candidate.evidence);
  const source = normalizeMemoryEvidence(sourceText);
  if (
    candidate.confidence !== AUTO_CONFIDENCE ||
    !evidence ||
    candidate.evidence.length > MAX_AUTO_MEMORY_CHARS ||
    candidate.value.length > MAX_AUTO_MEMORY_CHARS ||
    !source.includes(evidence) ||
    !sourceText.includes(candidate.evidence) ||
    candidate.value !== candidate.evidence
  ) {
    return "unsupported_evidence";
  }

  if (isMemoryQuestion(candidate.evidence) || isMemoryQuestion(sourceText)) {
    return "unsupported_evidence";
  }

  if (candidate.kind === "preference") {
    return candidate.key !== null &&
      candidate.key === preferenceMemoryKey(candidate.evidence) &&
      isSupportedPreferenceEvidence(evidence)
      ? "accepted"
      : "unsupported_evidence";
  }

  if (candidate.kind === "project") {
    return isSupportedProjectEvidence(candidate.key ?? "", evidence)
      ? "accepted"
      : "unsupported_evidence";
  }

  return "unsupported_evidence";
}

export function normalizeMemoryEvidence(value: string): string {
  return value
    .normalize("NFC")
    .trim()
    .replace(/\s+/gu, " ")
    .toLocaleLowerCase();
}

export function containsSensitiveMemoryData(value: string): boolean {
  return (
    /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/iu.test(value) ||
    /(?:รหัสผ่าน|พาสเวิร์ด|รหัส\s*otp|เลขบัตรประชาชน|เลขบัตรเครดิต|เลขบัญชีธนาคาร|api[_ -]?key|access[_ -]?token|password|passcode|one[- ]time password|secret|credential)/iu.test(
      value,
    ) ||
    /(?:^|\D)0[689]\d(?:[ -]?\d){7,8}(?:\D|$)/u.test(value) ||
    /(?:\d[ -]?){13,19}/u.test(value)
  );
}

function isSupportedPreferenceEvidence(normalized: string): boolean {
  return (
    /^(?:ฉัน|ผม|ดิฉัน|หนู|เรา)\s*(?:ไม่ชอบ|ชอบ|โปรดปราน)\s*\S/u.test(
      normalized,
    ) ||
    /^i\s+(?:like|love|prefer|dislike|don't\s+like|do\s+not\s+like)\s+\S/u.test(
      normalized,
    )
  );
}

function isSupportedProjectEvidence(key: string, normalized: string): boolean {
  if (!key.startsWith("project:")) return false;
  const keyName = normalizeProjectName(key.slice("project:".length));
  if (!keyName || keyName.length > 64) return false;

  const ownerStatement =
    /(?:โปรเจกต์|โครงการ)\s*ของ(?:ฉัน|ผม|ดิฉัน|หนู|เรา)/u.test(normalized) ||
    /(?:ฉัน|ผม|ดิฉัน|หนู|เรา)\s*(?:กำลังทำ|ทำ|พัฒนา|ดูแล|รับผิดชอบ).{0,48}(?:โปรเจกต์|โครงการ)/u.test(
      normalized,
    ) ||
    /\bmy\s+project\b/u.test(normalized) ||
    /\bi\s+(?:am\s+)?(?:working on|building|developing|maintain|own)\s+(?:my\s+)?project\b/u.test(
      normalized,
    );
  if (!ownerStatement) return false;

  const namePatterns = [
    /(?:โปรเจกต์|โครงการ)\s*(?:ของ(?:ฉัน|ผม|ดิฉัน|หนู|เรา)\s*)?(?:ชื่อ\s*)?([\p{L}\p{N}][\p{L}\p{N}._-]*(?:\s+[\p{L}\p{N}][\p{L}\p{N}._-]*){0,4}?)(?=\s+(?:ใช้|ทำ|พัฒนา|สร้าง|ดูแล|เกี่ยวกับ|คือ)(?:\s|$)|[,;:!?。！？\n]|$)/iu,
    /\b(?:my\s+)?project\s+(?:named\s+|called\s+)?([\p{L}\p{N}][\p{L}\p{N}._-]*(?:\s+[\p{L}\p{N}][\p{L}\p{N}._-]*){0,4}?)(?=\s+(?:uses?|is|built|running|written|for|about)(?:\s|$)|[,;:!?\n]|$)/iu,
  ];
  const evidenceName =
    namePatterns
      .map((pattern) => pattern.exec(normalized)?.[1])
      .find(Boolean) ?? "";
  return Boolean(
    evidenceName && normalizeProjectName(evidenceName) === keyName,
  );
}

function normalizeProjectName(value: string): string {
  return normalizeMemoryEvidence(value)
    .replace(/[_-]+/gu, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}
