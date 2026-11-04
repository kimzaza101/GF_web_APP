/**
 * Chat status line for a `memory.candidate` event. Built only from the System
 * write receipt, so the chat never shows "saved" unless the write happened.
 * Ignored automatic candidates stay silent.
 */
export function memoryNoteFor(data) {
  if (!data || typeof data !== "object") return null;
  const value = typeof data.value === "string" ? data.value.trim() : "";
  if (data.action === "stored" || data.action === "updated") {
    return {
      ok: true,
      text: value ? `บันทึกความจำแล้ว: ${value}` : "บันทึกความจำแล้ว",
    };
  }
  if (data.action === "failed" && data.reason === "sensitive_data") {
    return {
      ok: false,
      text: "ไม่บันทึกความจำ: ข้อมูลอ่อนไหว เช่น รหัสผ่าน จะไม่ถูกเก็บ",
    };
  }
  if (data.action === "failed") {
    return {
      ok: false,
      text: "บันทึกความจำไม่สำเร็จ ลองใหม่อีกครั้ง",
    };
  }
  return null;
}
