const THAI_CAPABILITY_QUESTION =
  /(?:คุณ\s*)?(?:ช่วยอะไรได้บ้าง|ทำอะไร(?:ให้(?:ฉัน|ผม|เรา))?ได้บ้าง|สามารถช่วยอะไรได้บ้าง)/u;
const ENGLISH_CAPABILITY_QUESTION =
  /\b(?:what can you do(?: for me)?|how can you help(?: me)?)\b/iu;

export function isCapabilityOverview(text) {
  if (typeof text !== "string") return false;
  const normalized = text.normalize("NFC").replace(/\s+/gu, " ").trim();
  return (
    THAI_CAPABILITY_QUESTION.test(normalized) ||
    ENGLISH_CAPABILITY_QUESTION.test(normalized)
  );
}

export function createCapabilityOverviewReply(coreInput, grant) {
  const grantKeys = new Set([
    ...(Array.isArray(grant?.tools) ? grant.tools : []),
    ...(Array.isArray(grant?.serviceScopes) ? grant.serviceScopes : []),
  ]);
  const allowedTools = Array.isArray(coreInput?.allowedTools)
    ? coreInput.allowedTools.filter(
        (tool) =>
          typeof tool?.executorKey === "string" &&
          grantKeys.has(tool.executorKey),
      )
    : [];
  const readKeys = new Set(
    allowedTools
      .filter((tool) => tool.effect === "read")
      .map((tool) => tool.executorKey),
  );
  const capabilities = [];

  if (
    readKeys.has("agenda.today.read") ||
    (readKeys.has("tasks.today.read") && readKeys.has("events.today.read"))
  ) {
    capabilities.push("ตรวจดูงานและนัดหมายของวันนี้");
  } else {
    if (readKeys.has("tasks.today.read"))
      capabilities.push("ตรวจดูงานของวันนี้");
    if (readKeys.has("events.today.read")) {
      capabilities.push("ตรวจดูนัดหมายของวันนี้");
    }
  }
  if (readKeys.has("memory.search")) {
    capabilities.push("ค้นคืนความจำที่เปิดใช้");
  }

  const isEnglish =
    typeof coreInput?.locale === "string" &&
    coreInput.locale.toLowerCase().startsWith("en");
  const hasWritePermission = allowedTools.some(
    (tool) => tool.effect === "write",
  );

  if (isEnglish) {
    const connected = capabilities.length
      ? `This run can ${capabilities.join(" and ")} from connected data.`
      : "This run has no permission to read connected app data.";
    const access = hasWritePermission
      ? "Any changes depend on the exact signed tool permission and required confirmation."
      : "App data is read-only for this run, so I cannot add, edit, or delete records.";
    return `I can answer general questions, explain topics, and offer advice. ${connected} ${access}`;
  }

  const connected = capabilities.length
    ? `รอบนี้${capabilities.join("และ")}จากข้อมูลแอปได้`
    : "รอบนี้ยังไม่มีสิทธิ์อ่านข้อมูลที่เชื่อมต่อกับแอป";
  const access = hasWritePermission
    ? "การเปลี่ยนข้อมูลขึ้นกับสิทธิ์เครื่องมือที่ลงนามไว้และการยืนยันที่กำหนด"
    : "สิทธิ์ข้อมูลแอปเป็นแบบอ่านอย่างเดียว จึงเพิ่ม แก้ไข หรือลบรายการไม่ได้";
  return `ฉันช่วยตอบคำถามทั่วไป อธิบายเรื่องต่าง ๆ และให้คำแนะนำได้ ${connected} ${access}`;
}
