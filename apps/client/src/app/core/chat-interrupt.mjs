const SYSTEM_CONTROL_WORDS = [
  "stop",
  "หยุด",
  "ยกเลิก",
  "mute",
  "cancel",
  "เงียบ",
  "ปิดเสียง",
];

/**
 * Recognize the same short interrupt phrases as the Gateway router so the
 * paired client can act on an active run without creating another AI run.
 */
export function classifyChatInterruptCommand(value) {
  const normalized = (value || "").trim().toLowerCase();
  if (normalized.startsWith("ปิดเสียง")) return "mute";
  if (
    !SYSTEM_CONTROL_WORDS.some(
      (word) =>
        normalized === word ||
        normalized.startsWith(`${word} `) ||
        normalized.endsWith(` ${word}`),
    )
  ) {
    return null;
  }

  if (
    normalized === "mute" ||
    normalized.startsWith("mute ") ||
    normalized.endsWith(" mute") ||
    normalized === "เงียบ" ||
    normalized.includes("ปิดเสียง")
  ) {
    return "mute";
  }

  return "stop";
}
