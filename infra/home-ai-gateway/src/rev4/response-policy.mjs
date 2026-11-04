const CONDITIONAL_APP_MANAGEMENT_OFFER =
  /(?:ถ้า|หาก).{0,100}(?:สามารถ)?ช่วย.{0,24}(?:จัดการ|ดูแล)(?:งาน|นัดหมาย|ข้อมูล|เวลา|ตารางเวลา).{0,100}$/u;
const EXPLICIT_DENIAL =
  /(?:ไม่สามารถ|ไม่ได้|ไม่มีเครื่องมือ|ยังไม่เปิด|ไม่อนุญาต)/u;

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

// "จำไว้แล้ว", "จะจำไว้", "บันทึกไว้เรียบร้อย", "จดจำไว้แล้ว", "I'll remember".
const MEMORY_SAVE_CLAIM =
  /(?:(?:จด)?จำ(?:\s*ไว้)?(?:\s*ให้)?\s*(?:แล้ว|เรียบร้อย)|จะ(?:\s*(?:คอย|ช่วย))?\s*(?:จด)?จำ|บันทึก(?:ความจำ|ไว้)?\s*(?:ให้\s*)?(?:แล้ว|เรียบร้อย)|ไม่ลืม|i(?:'ll| will)\s+remember|i(?:'ve| have)\s+(?:saved|noted|remembered)|noted\b)/iu;
const NEGATED_MEMORY_CLAIM =
  /(?:ไม่สำเร็จ|ยังไม่ได้|ไม่ได้บันทึก|บันทึกไม่|not\s+saved|couldn['’]t|could\s+not)/iu;

/**
 * Remove "I remembered it" claims unless the System confirmed a memory write
 * in this run. Saving is shown by a System chip, never by model text.
 */
export function createMemoryClaimGuard(memorySaved) {
  let emittedText = false;
  return (sentence) => {
    if (memorySaved || typeof sentence !== "string" || !sentence) {
      if (sentence?.trim()) emittedText = true;
      return sentence;
    }
    // NFC, not NFKC: NFKC splits Thai sara am (ำ) and breaks "จำ".
    const normalized = sentence.normalize("NFC").replace(/\s+/gu, " ");
    if (
      !MEMORY_SAVE_CLAIM.test(normalized) ||
      NEGATED_MEMORY_CLAIM.test(normalized)
    ) {
      if (sentence.trim()) emittedText = true;
      return sentence;
    }
    // Drop the claim; only a reply that would otherwise be empty gets a
    // neutral acknowledgement.
    if (emittedText) return "";
    emittedText = true;
    const trailing = /\s*$/u.exec(sentence)?.[0] ?? "";
    return `รับทราบค่ะ${trailing}`;
  };
}
