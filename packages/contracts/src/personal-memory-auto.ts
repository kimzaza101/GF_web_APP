import type { PersonalMemoryAutoCandidate } from "./personal-memory.js";

const MAX_AUTO_MEMORY_CHARS = 200;
const AUTO_CONFIDENCE = 0.99;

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

  const patterns = [
    {
      key: "preference.like",
      pattern:
        /^(?:ฉัน|ผม|ดิฉัน|หนู|เรา)\s*(?:ชอบ|โปรดปราน)\s*[^.!?。！？\n]{1,160}/iu,
    },
    {
      key: "preference.dislike",
      pattern: /^(?:ฉัน|ผม|ดิฉัน|หนู|เรา)\s*ไม่ชอบ\s*[^.!?。！？\n]{1,160}/iu,
    },
    {
      key: "preference.like",
      pattern: /^I\s+(?:like|love|prefer)\s+[^.!?\n]{1,160}/iu,
    },
    {
      key: "preference.dislike",
      pattern:
        /^I\s+(?:dislike|don't\s+like|do\s+not\s+like)\s+[^.!?\n]{1,160}/iu,
    },
  ];

  for (const entry of patterns) {
    const match = entry.pattern.exec(source);
    const evidence = match?.[0]?.trim();
    if (!evidence || evidence.length > MAX_AUTO_MEMORY_CHARS) continue;
    return {
      kind: "preference",
      key: entry.key,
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

  if (candidate.kind === "preference") {
    return ["preference.like", "preference.dislike"].includes(
      candidate.key ?? "",
    ) && isSupportedPreferenceEvidence(candidate.key ?? "", evidence)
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

function isSupportedPreferenceEvidence(
  key: string,
  normalized: string,
): boolean {
  if (key === "preference.like") {
    return (
      /^(?:ฉัน|ผม|ดิฉัน|หนู|เรา)\s*(?:ชอบ|โปรดปราน)\s*\S/u.test(normalized) ||
      /^i\s+(?:like|love|prefer)\s+\S/u.test(normalized)
    );
  }
  return (
    /^(?:ฉัน|ผม|ดิฉัน|หนู|เรา)\s*ไม่ชอบ\s*\S/u.test(normalized) ||
    /^i\s+(?:dislike|don't\s+like|do\s+not\s+like)\s+\S/u.test(normalized)
  );
}

function isSupportedProjectEvidence(key: string, normalized: string): boolean {
  if (!key.startsWith("project:")) return false;
  const keyName = normalizeProjectName(key.slice("project:".length));
  if (!keyName || keyName.length > 64) return false;

  if (!hasProjectOwnerStatement(normalized)) return false;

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

/** Necessary policy precondition, not permission to store a candidate. */
export function canExtractAutomaticProjectMemory(sourceText: string): boolean {
  return (
    !containsSensitiveMemoryData(sourceText) &&
    hasProjectOwnerStatement(normalizeMemoryEvidence(sourceText))
  );
}

function hasProjectOwnerStatement(normalized: string): boolean {
  return (
    /(?:โปรเจกต์|โครงการ)\s*ของ(?:ฉัน|ผม|ดิฉัน|หนู|เรา)/u.test(normalized) ||
    /(?:ฉัน|ผม|ดิฉัน|หนู|เรา)\s*(?:กำลังทำ|ทำ|พัฒนา|ดูแล|รับผิดชอบ).{0,48}(?:โปรเจกต์|โครงการ)/u.test(
      normalized,
    ) ||
    /\bmy\s+project\b/u.test(normalized) ||
    /\bi\s+(?:am\s+)?(?:working on|building|developing|maintain|own)\s+(?:my\s+)?project\b/u.test(
      normalized,
    )
  );
}

function normalizeProjectName(value: string): string {
  return normalizeMemoryEvidence(value)
    .replace(/[_-]+/gu, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}
