/**
 * Intent Router (Section 3 of ai_assistant_architecture_v1.md)
 * Classifies user message into:
 * - 'conversation': Pure chitchat, feelings, greetings -> directly to Persona
 * - 'tool': Single or straightforward tool action -> Fast Tool Planner
 * - 'complex_tool': Multi-step, conditional logic -> Deep Planner
 */

const TOOL_KEYWORDS = [
  // Task keywords
  "งาน",
  "สร้างงาน",
  "เพิ่มงาน",
  "สิ่งที่ต้องทำ",
  "ทำเสร็จ",
  "ลบงาน",
  "แก้งาน",
  "task",
  "todo",
  // Calendar / Schedule keywords
  "นัด",
  "นัดหมาย",
  "ตาราง",
  "ตารางงาน",
  "ปฏิทิน",
  "ประชุม",
  "ว่างไหม",
  "เวลาว่าง",
  "event",
  "calendar",
  "schedule",
  // Reminder keywords
  "เตือน",
  "เตือนความจำ",
  "remind",
  "reminder",
  // Notes keywords
  "บันทึก",
  "จด",
  "ค้นหาบันทึก",
  "โน้ต",
  "note",
  "notes",
  // Action verbs
  "สร้าง",
  "เพิ่ม",
  "แก้ไข",
  "ลบ",
  "ยกเลิก",
  "เช็ก",
  "ตรวจสอบ",
];

const COMPLEX_MARKERS = [
  "ถ้า",
  "หาก",
  "แต่",
  "ห้าม",
  "แล้วค่อย",
  "ถ้าว่าง",
  "หลังจากนั้น",
  "ไม่ชน",
  "เงื่อนไข",
];

export function routeIntent(userText) {
  if (!userText || typeof userText !== "string") {
    return {
      intent: "conversation",
      confidence: 1.0,
      domains: [],
    };
  }

  const text = userText.trim().toLowerCase();

  // Check matching tool domains
  const domains = [];
  if (text.includes("งาน") || text.includes("task") || text.includes("todo"))
    domains.push("tasks");
  if (
    text.includes("นัด") ||
    text.includes("ตาราง") ||
    text.includes("ปฏิทิน") ||
    text.includes("calendar") ||
    text.includes("ประชุม")
  )
    domains.push("calendar");
  if (
    text.includes("บันทึก") ||
    text.includes("จด") ||
    text.includes("โน้ต") ||
    text.includes("note")
  )
    domains.push("notes");
  if (text.includes("เตือน") || text.includes("remind"))
    domains.push("reminders");

  const hasToolKeyword = TOOL_KEYWORDS.some((kw) => text.includes(kw));

  if (!hasToolKeyword && domains.length === 0) {
    return {
      intent: "conversation",
      confidence: 0.95,
      domains: [],
    };
  }

  // Check complexity markers (e.g. conditional logic: "ถ้าว่างหลังบ่ายสองให้นัด... แต่ห้าม...")
  const complexMatchCount = COMPLEX_MARKERS.filter((cm) =>
    text.includes(cm),
  ).length;
  if (
    complexMatchCount >= 2 ||
    (text.includes("ถ้า") && text.includes("ให้"))
  ) {
    return {
      intent: "complex_tool",
      confidence: 0.88,
      domains,
    };
  }

  return {
    intent: "tool",
    confidence: 0.92,
    domains,
  };
}
