const CONDITIONAL_APP_MANAGEMENT_OFFER =
  /(?:ถ้า|หาก).{0,100}(?:สามารถ)?ช่วย.{0,24}(?:จัดการ|ดูแล)(?:งาน|นัดหมาย|ข้อมูล|เวลา|ตารางเวลา).{0,100}$/u;
const EXPLICIT_DENIAL =
  /(?:ไม่สามารถ|ไม่ได้|ไม่มีเครื่องมือ|ยังไม่เปิด|ไม่อนุญาต)/u;
const CONDITIONAL_STARTERS = ["ถ้า", "หาก"];
const PARTIAL_CONDITIONAL_STARTERS = ["ถ", "ถ้", "ห", "หา"];

/**
 * Return the prefix that can be streamed before a complete conditional
 * sentence is available to the unsupported-app-offer sanitizer.
 */
export function safeUnsupportedAppManagementOfferStreamPrefixLength(value) {
  if (typeof value !== "string") return 0;
  let safeLength = value.length;
  for (const marker of CONDITIONAL_STARTERS) {
    const index = value.indexOf(marker);
    if (index >= 0) safeLength = Math.min(safeLength, index);
  }
  for (
    let index = Math.max(0, value.length - 2);
    index < value.length;
    index += 1
  ) {
    const suffix = value.slice(index);
    if (
      PARTIAL_CONDITIONAL_STARTERS.some((marker) => marker.startsWith(suffix))
    ) {
      safeLength = Math.min(safeLength, index);
    }
  }
  return safeLength;
}

/**
 * Replace vague conditional offers to manage app data when the signed tool
 * catalog does not include an app action. Run on complete sentences before
 * publishing them so unsupported capability claims never reach the client.
 */
export function sanitizeUnsupportedAppManagementOffer(sentence) {
  if (typeof sentence !== "string" || sentence.length === 0) return sentence;
  const normalized = sentence.normalize("NFKC").replace(/\s+/gu, " ").trim();
  if (
    EXPLICIT_DENIAL.test(normalized) ||
    !CONDITIONAL_APP_MANAGEMENT_OFFER.test(normalized)
  ) {
    return sentence;
  }
  return sentence.replace(
    CONDITIONAL_APP_MANAGEMENT_OFFER,
    "ถ้าอยากเล่าเพิ่มเติม เรายินดีรับฟังค่ะ",
  );
}
