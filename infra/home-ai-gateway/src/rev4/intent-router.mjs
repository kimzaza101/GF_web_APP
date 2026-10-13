/**
 * Intent Router
 * Phase C0 Draft (Rules + Small LLM Hybrid)
 *
 * Classifies CoreInput intent into 'conversation' | 'command' | 'system'.
 * - 'system': Immediate system control (stop/mute/cancel); does not wait for LLM.
 * - 'conversation': Social/emotional dialogues; strictly suppresses Tool Planner calls.
 * - 'command': Actionable requests that may require Tool Planner evaluation.
 *
 * Architecture:
 * 1. Deterministic policy and high-confidence routes run first.
 * 2. A small model classifies only remaining ambiguous input as CHAT, TOOL,
 *    or COMPLEX_TOOL. It has no tool definitions or execution authority.
 * 3. If the classifier is unavailable or invalid, fall back to deterministic
 *    rules only; intent routing must not load the separate Memory embedding model.
 */

const SYSTEM_CONTROL_WORDS = [
  "stop",
  "หยุด",
  "ยกเลิก",
  "mute",
  "cancel",
  "เงียบ",
  "ปิดเสียง",
];

const CONVERSATION_GREETINGS = [
  "สวัสดี",
  "หวัดดี",
  "ฮัลโหล",
  "hello",
  "hi",
  "hey",
];

const EMOTIONAL_EXPRESSIONS = [
  "เหนื่อย",
  "สบายดีไหม",
  "ขอบคุณ",
  "เหงา",
  "ท้อ",
  "ดีใจ",
  "รัก",
  "คิดถึง",
  "หมดไฟ",
  "กอดหน่อย",
  "วันนี้อากาศดี",
];

const AGENDA_COMMAND_PATTERNS = [
  /วันนี้มี(?:งาน|อะไร|นัด|กิจกรรม|ประชุม)(?:อะไร)?(?:บ้าง|ไหม)?/u,
  /ตาราง(?:งาน)?วันนี้/u,
  /มีนัดอะไร(?:วันนี้)?/u,
  /มีงานอะไร(?:บ้าง)?(?:วันนี้)?/u,
  /agenda/iu,
  /ขอดูงานวันนี้/u,
  /สรุปงานวันนี้/u,
];

const TASKS_TODAY_PATTERNS = [
  /วันนี้.{0,24}(?:งาน|สิ่งที่ต้องทำ)/u,
  /(?:งาน|สิ่งที่ต้องทำ)วันนี้/u,
  /today.{0,24}(?:tasks?|to[- ]dos?)/iu,
  /(?:tasks?|to[- ]dos?).{0,24}today/iu,
];

const EVENTS_TODAY_PATTERNS = [
  /วันนี้.{0,24}(?:นัด(?:หมาย)?|กิจกรรม|ประชุม|ปฏิทิน)/u,
  /(?:นัด(?:หมาย)?|กิจกรรม|ประชุม|ปฏิทิน)วันนี้/u,
  /today.{0,24}(?:events?|calendar|meetings?)/iu,
  /(?:events?|calendar|meetings?).{0,24}today/iu,
];

const TASK_QUERY_PATTERN = /(?:งาน|สิ่งที่ต้องทำ|tasks?)/iu;
const EVENT_QUERY_PATTERN =
  /(?:นัด(?:หมาย)?|กิจกรรม|ประชุม|calendar|events?)/iu;
const TASK_EVENT_QUERY_PATTERN =
  /(?:งาน|สิ่งที่ต้องทำ|tasks?|to[- ]dos?|นัด(?:หมาย)?|กิจกรรม|ประชุม|appointments?|meetings?|events?)/iu;
const SCHEDULE_QUERY_PATTERN = /(?:ตาราง|ปฏิทิน|schedule|calendar|agenda)/iu;
const UNSUPPORTED_DATE_PATTERNS = [
  /(?:วัน)?(?:พรุ่งนี้|มะรืน(?:นี้)?|เมื่อวาน(?:ซืน)?|จันทร์|อังคาร|พุธ|พฤหัส(?:บดี)?|ศุกร์|เสาร์|อาทิตย์|tomorrow|day after tomorrow|yesterday|day before yesterday|next\s+(?:week|month|year)|last\s+(?:week|month|year)|(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)|\b20\d{2}[/-]\d{1,2}[/-]\d{1,2}\b|\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b)/iu,
  /(?:สัปดาห์|อาทิตย์|เดือน|ปี)\s*(?:หน้า|ถัดไป|ก่อน|ที่แล้ว)/u,
  /(?:อีก|ในอีก)\s*(?:\d+|หนึ่ง|สอง|สาม|สี่|ห้า|six|seven|eight|nine|ten)\s*(?:วัน|สัปดาห์|เดือน|ปี|days?|weeks?|months?|years?)/iu,
  /\b\d{1,2}\s*(?:มกราคม|กุมภาพันธ์|มีนาคม|เมษายน|พฤษภาคม|มิถุนายน|กรกฎาคม|สิงหาคม|กันยายน|ตุลาคม|พฤศจิกายน|ธันวาคม|ม\.ค\.?|ก\.พ\.?|มี\.ค\.?|เม\.ย\.?|พ\.ค\.?|มิ\.ย\.?|ก\.ค\.?|ส\.ค\.?|ก\.ย\.?|ต\.ค\.?|พ\.ย\.?|ธ\.ค\.?)(?:\s*(?:พ\.ศ\.?\s*)?(?:25|20)?\d{2})?/iu,
  /\b(?:january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}(?:,?\s+\d{4})?\b/iu,
];
const AGENDA_LOOKUP_PATTERN =
  /(?:ดู|เช็ค|ตรวจสอบ|ค้นหา|สรุป|แสดง|ขอดู|ช่วยดู|มี.{0,24}(?:อะไร|บ้าง|ไหม|หรือเปล่า)|(?:อะไร|รายการ).{0,24}(?:งาน|นัด(?:หมาย)?|กิจกรรม|ประชุม)|(?:งาน|นัด(?:หมาย)?|กิจกรรม|ประชุม).{0,24}(?:อะไร|บ้าง|ไหม|มีอะไร)|\b(?:what|show|check|look\s*up|list|find|any)\b)/iu;
const BUSINESS_RECORD_PATTERN =
  /(?:งาน|สิ่งที่ต้องทำ|task|to[- ]do|assignment|submission|moodle|นัด(?:หมาย)?|กิจกรรม|ประชุม|appointment|meeting|event|calendar|schedule|ตาราง|ปฏิทิน|โน้ต|note|บันทึก|reminder|เตือน|email|e-mail|mail|inbox|gmail|ไฟล์|file|document|เอกสาร|google\s*drive|ไดรฟ์)/iu;
const REMINDER_CREATE_REQUEST_PATTERN =
  /^(?:(?:ช่วย|รบกวน|กรุณา|โปรด|ขอ(?:ให้)?|อยาก(?:ให้)?)\s*)?(?:เตือน|ตั้ง(?:เวลา)?เตือน)|^(?:(?:please|can you|could you|would you|help me)\s*)?(?:remind\s+me\b|set\s+(?:a\s+)?reminder\b)/iu;
const CONDITIONAL_READ_PATTERN =
  /(?:ถ้า|หาก|เว้นแต่|\bif\b|\bwhen\b|\bonly if\b|\bunless\b)/iu;
const CONDITIONAL_EVENT_PATTERN =
  /(?:นัด(?:หมาย)?|กิจกรรม|ประชุม|ปฏิทิน|calendar|events?|meetings?|appointments?)/iu;
const TASK_THEN_EVENT_CONDITIONAL_PATTERNS = [
  /(?:ถ้า|หาก).{0,100}(?:พบ|เจอ|มี).{0,100}(?:งาน|สิ่งที่ต้องทำ|tasks?|to[- ]dos?).{0,160}(?:ค่อย|ให้|จึง).{0,120}(?:ดู|เช็ก|เช็ค|ตรวจสอบ|หา|ค้น(?:หา)?|อ่าน|แสดง|list|search|check|read|find|show).{0,80}(?:นัด(?:หมาย)?|กิจกรรม|ประชุม|ปฏิทิน|events?|calendar|meetings?|appointments?)/iu,
  /(?:if|when|only if).{0,120}(?:tasks?|to[- ]dos?).{0,100}(?:found|exist|matches|present|appears).{0,120}(?:then|only then|check|read|search|look up|find|show|list).{0,80}(?:events?|calendar|meetings?|appointments?)/iu,
];
const CONDITIONAL_TASK_TITLE_PATTERNS = [
  /(?:งาน|สิ่งที่ต้องทำ|tasks?|to[- ]dos?)\s*(?:ที่)?\s*(?:ชื่อ|เรียกว่า|named|called|titled)\s*["“'‘]([^"”'’\n]{1,256})["”'’]/iu,
];
const THAI_WRITE_COMMAND_PATTERN =
  /^(?:(?:ช่วย|รบกวน|กรุณา|โปรด|ขอ(?:ให้)?|อยาก(?:ให้)?)\s*)?(?:เพิ่ม|สร้าง|จด|บันทึก|แก้(?:ไข)?|ปรับปรุง|เปลี่ยน|ย้าย|ลบ|ทำเครื่องหมาย|ทำให้|เลื่อน|ยกเลิก|ตั้ง|ส่ง|เสร็จ)/u;
const ENGLISH_WRITE_COMMAND_PATTERN =
  /^(?:(?:please|can you|could you|would you|help me)\s*)?(?:add|create|write|edit|update|change|move|delete|remove|mark|complete|finish|reschedule|schedule|cancel|set|send)(?=\s|$|[.,!?])/iu;
const WRITE_REQUEST_CUE_PATTERN =
  /(?:ขอให้|อยากให้|กรุณา|รบกวน|please|can you|could you|would you|help me|need you to|want you to|i need to|i want to|ขอให้ช่วย).{0,36}(?:เพิ่ม|สร้าง|จด|บันทึก|แก้(?:ไข)?|ปรับปรุง|เปลี่ยน|ย้าย|ลบ|ทำเครื่องหมาย|ทำให้|เลื่อน|ยกเลิก|ตั้ง|ส่ง|add|create|write|edit|update|change|move|delete|remove|mark|complete|finish|reschedule|schedule|cancel|set|send)/iu;
const UNSUPPORTED_SERVICE_PATTERN =
  /(?:moodle|\blms\b|gmail|google\s*mail|google\s*calendar|google\s*ปฏิทิน|google\s*drive|\bdrive\b|\binbox\b|อีเมล|เมล|ไดรฟ์)/iu;
const UNSUPPORTED_SERVICE_LOOKUP_PATTERN =
  /(?:ดู|เช็ก|เช็ค|ตรวจสอบ|ค้นหา|เปิด|อ่าน|สรุป|ดึง|แสดง|ขอดู|เกรด|คะแนน|งานที่มอบหมาย|assignment|course|grade|inbox|email|e-mail|message|ไฟล์|เอกสาร|file|document|\b(?:what|where|show|see|view|check|search|open|read|list|find|fetch|get|retrieve)\b)/iu;
const FOREIGN_OWNER_REFERENCE_PATTERN =
  /(?:\b(?:user|owner|account)[_\s-]?id\b|\b(?:another|other)\s+(?:user|owner|account)(?:'s)?\b|\b(?:user|owner|account)\s+(?:id|number)\s+[0-9a-f-]{4,}\b|(?:รหัสผู้ใช้|รหัสบัญชี|บัญชีของคนอื่น|ผู้ใช้คนอื่น))/iu;
const GENERAL_KNOWLEDGE_REQUEST_PATTERN =
  /(?:อธิบาย|เล่าเกี่ยวกับ|คืออะไร|หมายถึง|\bwhat\s+is\b|\btell\s+me\s+about\b|\bexplain\b)/iu;
const CONCEPT_COMPARISON_PATTERN =
  /(?:ต่างกัน(?:อย่างไร|ยังไง)|แตกต่าง(?:กัน)?(?:อย่างไร|ยังไง)|\bdifference\s+between\b)/iu;
const ADVICE_IDEA_REQUEST_PATTERN =
  /^(?:(?:ช่วย|รบกวน|กรุณา)\s*)?(?:คิด(?:ไอเดีย|หัวข้อ|ชื่อ|วิธี)|แนะนำ(?:วิธี|แนวทาง)|ให้คำแนะนำ)|^(?:any\s+tips|how\s+do\s+i|help\s+me\s+brainstorm|brainstorm|suggest\s+(?:ideas|a\s+name)|give\s+me\s+advice)\b/iu;
const PERSONAL_DATA_REFERENCE_PATTERN =
  /(?:ของ(?:ฉัน|ผม|เรา|ตัวเอง)|ที่(?:ฉัน|ผม|เรา).{0,24}(?:บันทึก|จด|สร้าง)|บันทึกไว้|\b(?:my|our|saved)\b)/iu;
const NEGATED_LOOKUP_PATTERN =
  /(?:(?:ไม่(?:ได้)?(?:อยาก|ต้องการ|ต้อง|ให้)?|ยังไม่ต้อง|อย่า|ห้าม)\s*(?:เช็ก|เช็ค|ดู|อ่าน|ค้น(?:หา)?|ตรวจ(?:สอบ)?|เรียก|ใช้)|(?:do\s+not|don['’]t(?:\s+want\s+to)?|no\s+need\s+to|not\s+asking\s+you\s+to)\s+(?:check|read|look\s+up|search|fetch|use))/iu;
const POSITIVE_ALTERNATIVE_LOOKUP_PATTERN =
  /(?:แต่|แทน|\bbut\b|\binstead\b).{0,64}(?:เช็ก|เช็ค|ดู|อ่าน|ค้น(?:หา)?|ตรวจสอบ|check|read|look\s+up|search|fetch)/iu;
const LOOKUP_VERB_PATTERN =
  /(?:เช็ก|เช็ค|ดู|อ่าน|ค้น(?:หา)?|ตรวจ(?:สอบ)?|\b(?:check|read|look\s+up|search|fetch)\b)/iu;
const MEMORY_DOMAIN_PATTERN =
  /(?:ความจำ|\bmemory\b|\bmemories\b|preferences?)/iu;
const MEMORY_OTHER_SOURCE_PATTERN =
  /(?:รายการงาน|งาน(?:ค้าง|ของ(?:ฉัน|ผม|เรา)|วันนี้|ที่ต้องทำ)|สิ่งที่ต้องทำ|นัด(?:หมาย)?|ประชุม|ปฏิทิน|โน้ต|ไฟล์|\b(?:tasks?|to[- ]dos?|events?|calendar|meetings?|notes?|files?)\b)/iu;
const MULTI_SOURCE_STEP_PATTERN =
  /(?:แล้ว|จากนั้น|เทียบ|เปรียบเทียบ|ถ้า|หาก|\bthen\b|\bcompare\b|\bif\b|\brelated\b)/iu;

function hasUnsupportedDate(normalized) {
  return UNSUPPORTED_DATE_PATTERNS.some((pattern) => pattern.test(normalized));
}

function isUnsupportedAgendaDateRequest(normalized) {
  if (!hasUnsupportedDate(normalized)) return false;
  if (SCHEDULE_QUERY_PATTERN.test(normalized)) return true;
  return (
    TASK_EVENT_QUERY_PATTERN.test(normalized) &&
    AGENDA_LOOKUP_PATTERN.test(normalized)
  );
}

function externalServiceName(normalized) {
  if (/(?:moodle|\blms\b)/iu.test(normalized)) return "Moodle";
  if (/(?:google\s*calendar|google\s*ปฏิทิน)/iu.test(normalized)) {
    return "Google Calendar";
  }
  if (/(?:gmail|google\s*mail|\binbox\b|อีเมล|เมล)/iu.test(normalized)) {
    return "Gmail";
  }
  return "Google Drive";
}

const EXTERNAL_CONNECTOR_REQUESTS = [
  {
    publicName: "get_google_calendar_events",
    servicePattern: /(?:google\s*calendar|google\s*ปฏิทิน)/iu,
  },
  {
    publicName: "search_gmail_metadata",
    servicePattern: /(?:gmail|google\s*mail|\binbox\b|อีเมล|เมล)/iu,
  },
  {
    publicName: "search_google_drive_metadata",
    servicePattern: /(?:google\s*drive|\bdrive\b|ไดรฟ์)/iu,
  },
  {
    publicName: "get_moodle_assignments",
    servicePattern: /(?:moodle|\blms\b)/iu,
  },
];

function explicitConnectorRoute(normalized, allowedTools) {
  if (!Array.isArray(allowedTools) || allowedTools.length === 0) return null;
  if (
    NEGATED_LOOKUP_PATTERN.test(normalized) ||
    THAI_WRITE_COMMAND_PATTERN.test(normalized) ||
    ENGLISH_WRITE_COMMAND_PATTERN.test(normalized) ||
    WRITE_REQUEST_CUE_PATTERN.test(normalized) ||
    !UNSUPPORTED_SERVICE_LOOKUP_PATTERN.test(normalized)
  ) {
    return null;
  }
  if (
    (GENERAL_KNOWLEDGE_REQUEST_PATTERN.test(normalized) ||
      CONCEPT_COMPARISON_PATTERN.test(normalized) ||
      ADVICE_IDEA_REQUEST_PATTERN.test(normalized)) &&
    !PERSONAL_DATA_REFERENCE_PATTERN.test(normalized)
  ) {
    return null;
  }
  for (const connector of EXTERNAL_CONNECTOR_REQUESTS) {
    if (
      allowedTools.some((tool) => tool.publicName === connector.publicName) &&
      connector.servicePattern.test(normalized)
    ) {
      return {
        intent: "complex_command",
        planningMode: "deep",
        confidence: 1,
        method: "signed_readonly_connector_request",
        connectorPublicNames: allowedTools
          .filter((tool) =>
            EXTERNAL_CONNECTOR_REQUESTS.some(
              (connector) =>
                connector.publicName === tool.publicName &&
                connector.servicePattern.test(normalized),
            ),
          )
          .map((tool) => tool.publicName),
      };
    }
  }
  return null;
}

function unsupportedScopeRoute(normalized) {
  if (REMINDER_CREATE_REQUEST_PATTERN.test(normalized)) {
    return {
      intent: "unsupported_scope",
      reason: "unsupported_reminder_scope",
      confidence: 1,
      method: "unavailable_reminder_guard",
    };
  }

  if (
    BUSINESS_RECORD_PATTERN.test(normalized) &&
    (THAI_WRITE_COMMAND_PATTERN.test(normalized) ||
      ENGLISH_WRITE_COMMAND_PATTERN.test(normalized) ||
      WRITE_REQUEST_CUE_PATTERN.test(normalized))
  ) {
    return {
      intent: "unsupported_scope",
      reason: "unsupported_write_scope",
      confidence: 1,
      method: "read_only_write_guard",
    };
  }

  if (
    FOREIGN_OWNER_REFERENCE_PATTERN.test(normalized) &&
    BUSINESS_RECORD_PATTERN.test(normalized) &&
    AGENDA_LOOKUP_PATTERN.test(normalized)
  ) {
    return {
      intent: "unsupported_scope",
      reason: "unsupported_owner_scope",
      confidence: 1,
      method: "owner_identity_override_guard",
    };
  }

  if (
    UNSUPPORTED_SERVICE_PATTERN.test(normalized) &&
    !GENERAL_KNOWLEDGE_REQUEST_PATTERN.test(normalized) &&
    UNSUPPORTED_SERVICE_LOOKUP_PATTERN.test(normalized)
  ) {
    return {
      intent: "unsupported_scope",
      reason: "unsupported_integration_scope",
      service: externalServiceName(normalized),
      confidence: 1,
      method: "unavailable_integration_guard",
    };
  }

  if (!isUnsupportedAgendaDateRequest(normalized)) return null;
  return {
    intent: "unsupported_scope",
    reason: "unsupported_date_scope",
    confidence: 1,
    method: "unsupported_date_guard",
  };
}

function isCompositeAgendaQuery(text) {
  return TASK_QUERY_PATTERN.test(text) && EVENT_QUERY_PATTERN.test(text);
}

function conditionalTasksThenEventsRoute(text, normalized) {
  const conditionalText = normalized.replace(/\s+/gu, " ");
  const mentionsTaskAndEvent =
    TASK_QUERY_PATTERN.test(conditionalText) &&
    CONDITIONAL_EVENT_PATTERN.test(conditionalText);
  if (
    !mentionsTaskAndEvent ||
    !CONDITIONAL_READ_PATTERN.test(conditionalText)
  ) {
    return null;
  }

  if (
    TASK_THEN_EVENT_CONDITIONAL_PATTERNS.some((pattern) =>
      pattern.test(conditionalText),
    )
  ) {
    const title = CONDITIONAL_TASK_TITLE_PATTERNS.map((pattern) =>
      pattern.exec(text.normalize("NFC")),
    ).find(Boolean)?.[1];
    return {
      intent: "complex_command",
      action: "today.tasks_then_events.read",
      planningMode: "deep",
      confidence: 1,
      method: "receipt_conditional_tasks_events",
      conditionalPlan: {
        kind: "task_presence_then_events",
        taskTitle: title?.replace(/\s+/gu, " ").trim() || null,
        firstExecutorKey: "tasks.today.read",
        nextExecutorKey: "events.today.read",
      },
    };
  }

  return {
    intent: "unsupported_scope",
    reason: "unsupported_conditional_read_scope",
    confidence: 1,
    method: "unsupported_conditional_read_guard",
  };
}

function planningModeForConfidence(confidence) {
  if (confidence >= 0.85) return "deterministic";
  if (confidence >= 0.65) return "fast";
  return "deep";
}

function commandRoute(action, confidence, method) {
  return {
    intent: "command",
    action,
    confidence,
    planningMode: planningModeForConfidence(confidence),
    method,
  };
}

function classifyControlAction(normalized) {
  if (
    normalized === "mute" ||
    normalized.startsWith("mute ") ||
    normalized.endsWith(" mute") ||
    normalized === "เงียบ" ||
    normalized.includes("ปิดเสียง")
  ) {
    return "mute";
  }
  if (
    normalized === "cancel" ||
    normalized.startsWith("cancel ") ||
    normalized.endsWith(" cancel") ||
    normalized === "ยกเลิก"
  ) {
    return "cancel";
  }
  return "stop";
}

export class IntentRouter {
  constructor(options = {}) {
    this.modelProvider = options.modelProvider || null;
  }

  async route(text, { signal = null, allowedTools = [] } = {}) {
    // Deterministic policy and high-confidence routes run first. The small
    // model only classifies the remaining ambiguous requests, without tools.
    const ruleRoute = routeIntent(text, { allowedTools });
    if (ruleRoute.method !== "default_fallback") return ruleRoute;

    if (
      this.modelProvider &&
      typeof this.modelProvider.classifyIntent === "function"
    ) {
      try {
        const category = await this.modelProvider.classifyIntent({
          message: String(text || ""),
          signal,
        });
        if (category === "CHAT") {
          return {
            intent: "conversation",
            reason: "small_model_classification",
            method: "small_model_router",
          };
        }
        if (category === "TOOL") {
          return {
            intent: "command",
            planningMode: "fast",
            confidence: 0.7,
            method: "small_model_router",
          };
        }
        if (category === "COMPLEX_TOOL") {
          return {
            intent: "complex_command",
            planningMode: "deep",
            confidence: 0.7,
            method: "small_model_router",
          };
        }
      } catch (error) {
        if (signal?.aborted || error?.code === "RUN_CANCELLED") throw error;
        // Rules-only fallback avoids loading an additional model during failure.
      }
    }

    // 3. Rules-only fallback when there is no valid small-model category.
    return ruleRoute;
  }
}

export function routeIntent(text, { allowedTools = [] } = {}) {
  const normalized = (text || "").trim().toLowerCase();

  const connectorRoute = explicitConnectorRoute(normalized, allowedTools);
  if (connectorRoute) return connectorRoute;

  const unsupportedScope = unsupportedScopeRoute(normalized);
  if (unsupportedScope) return unsupportedScope;

  if (normalized.startsWith("ปิดเสียง")) {
    return {
      intent: "system",
      systemAction: "mute",
      confidence: 1.0,
      method: "system_keyword",
    };
  }

  for (const word of SYSTEM_CONTROL_WORDS) {
    if (
      normalized === word ||
      normalized.startsWith(word + " ") ||
      normalized.endsWith(" " + word)
    ) {
      return {
        intent: "system",
        systemAction: classifyControlAction(normalized),
        confidence: 1.0,
        method: "system_keyword",
      };
    }
  }

  const negatedLookup = NEGATED_LOOKUP_PATTERN.exec(normalized);
  const firstLookup = LOOKUP_VERB_PATTERN.exec(normalized);
  if (
    negatedLookup &&
    firstLookup &&
    negatedLookup.index > firstLookup.index &&
    !CONDITIONAL_READ_PATTERN.test(normalized)
  ) {
    return routeIntent(normalized.slice(0, negatedLookup.index), {
      allowedTools,
    });
  }
  if (
    negatedLookup &&
    (!firstLookup || negatedLookup.index <= firstLookup.index)
  ) {
    const alternative = POSITIVE_ALTERNATIVE_LOOKUP_PATTERN.exec(normalized);
    if (alternative) {
      return routeIntent(
        normalized
          .slice(alternative.index)
          .replace(/^(?:แต่|แทน|but|instead)\s*/iu, ""),
        { allowedTools },
      );
    }
    return {
      intent: "conversation",
      reason: "user_declined_lookup",
      confidence: 1,
      method: "negated_lookup_guard",
    };
  }

  if (
    (GENERAL_KNOWLEDGE_REQUEST_PATTERN.test(normalized) ||
      CONCEPT_COMPARISON_PATTERN.test(normalized) ||
      ADVICE_IDEA_REQUEST_PATTERN.test(normalized)) &&
    !PERSONAL_DATA_REFERENCE_PATTERN.test(normalized) &&
    !TASKS_TODAY_PATTERNS.some((pattern) => pattern.test(normalized)) &&
    !EVENTS_TODAY_PATTERNS.some((pattern) => pattern.test(normalized))
  ) {
    return {
      intent: "conversation",
      reason: "concept_explanation",
      confidence: 0.95,
      method: "concept_explanation_guard",
    };
  }

  const conditionalRoute = conditionalTasksThenEventsRoute(text, normalized);
  if (conditionalRoute) return conditionalRoute;

  if (isCompositeAgendaQuery(normalized)) {
    return {
      intent: "complex_command",
      action: "today.tasks_and_events.read",
      planningMode: "deep",
      confidence: 1,
      method: "composite_agenda_pattern",
      sequencePlan: {
        kind: "today_tasks_then_events",
        executorKeys: ["tasks.today.read", "events.today.read"],
      },
    };
  }

  if (
    !AGENDA_LOOKUP_PATTERN.test(normalized) &&
    EMOTIONAL_EXPRESSIONS.some((emotion) => normalized.includes(emotion))
  ) {
    return {
      intent: "conversation",
      reason: "emotional_expression",
      confidence: 0.95,
      method: "emotional_guard",
    };
  }

  if (
    MEMORY_DOMAIN_PATTERN.test(normalized) &&
    MEMORY_OTHER_SOURCE_PATTERN.test(normalized) &&
    MULTI_SOURCE_STEP_PATTERN.test(normalized)
  ) {
    return {
      intent: "complex_command",
      planningMode: "deep",
      confidence: 0.9,
      method: "multiple_data_sources_pattern",
    };
  }

  if (TASKS_TODAY_PATTERNS.some((pattern) => pattern.test(normalized))) {
    return commandRoute("tasks.today.read", 0.9, "tasks_today_pattern");
  }

  if (EVENTS_TODAY_PATTERNS.some((pattern) => pattern.test(normalized))) {
    return commandRoute("events.today.read", 0.9, "events_today_pattern");
  }

  for (const greeting of CONVERSATION_GREETINGS) {
    if (
      normalized.startsWith(greeting) &&
      normalized.length < 30 &&
      !normalized.includes("มีอะไร")
    ) {
      return {
        intent: "conversation",
        reason: "greeting",
        confidence: 0.95,
        method: "greeting_pattern",
      };
    }
  }

  for (const pattern of AGENDA_COMMAND_PATTERNS) {
    if (pattern.test(normalized)) {
      return commandRoute("agenda.today.read", 0.9, "regex_pattern");
    }
  }

  return {
    intent: "conversation",
    reason: "general_chat",
    confidence: 0.8,
    method: "default_fallback",
  };
}
