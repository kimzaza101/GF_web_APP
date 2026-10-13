/**
 * Companion Persona Engine (Section 2.3 & 18 of ai_assistant_architecture_v1.md)
 * Synthesizes natural Thai conversation and structured emotion/intent for Live2D & TTS
 * Aligned with @secretary/behavior-planner EMOTION_NAMES and G08 schema validation
 */

export const CANONICAL_EMOTIONS = Object.freeze([
  "neutral",
  "happy",
  "excited",
  "thinking",
  "worried",
  "annoyed",
  "shy",
  "sad",
  "sleepy",
  "surprised",
]);

export const EMOTION_SYNONYMS = Object.freeze({
  cheerful: "happy",
  caring: "happy",
  playful: "happy",
  angry: "annoyed",
  frustrated: "annoyed",
  relaxed: "neutral",
  calm: "neutral",
  focused: "thinking",
  curious: "thinking",
  apologetic: "worried",
  concerned: "worried",
  nervous: "shy",
  tired: "sleepy",
  shocked: "surprised",
});

export const CANONICAL_INTENTS = Object.freeze([
  "greet",
  "inform",
  "confirm",
  "question",
  "encourage",
  "tease",
  "comfort",
  "clarify",
  "action",
]);

export const CANONICAL_STATES = Object.freeze([
  "normal",
  "casual",
  "focused",
  "playful",
]);

export function normalizeEmotion(rawEmotion) {
  if (typeof rawEmotion !== "string") return "neutral";
  const lower = rawEmotion.trim().toLowerCase();
  if (CANONICAL_EMOTIONS.includes(lower)) return lower;
  if (EMOTION_SYNONYMS[lower]) return EMOTION_SYNONYMS[lower];
  return "neutral";
}

export function normalizeIntent(rawIntent) {
  if (typeof rawIntent !== "string") return "inform";
  const lower = rawIntent.trim().toLowerCase();
  if (CANONICAL_INTENTS.includes(lower)) return lower;
  return "inform";
}

export function sanitizeIntensity(rawIntensity) {
  const num =
    typeof rawIntensity === "number"
      ? rawIntensity
      : parseFloat(String(rawIntensity));
  if (Number.isNaN(num) || !Number.isFinite(num)) return 0.5;
  return Math.max(0.0, Math.min(1.0, Math.round(num * 100) / 100));
}

export function normalizeConversationState(rawState) {
  if (typeof rawState !== "string") return "normal";
  const lower = rawState.trim().toLowerCase();
  if (CANONICAL_STATES.includes(lower)) return lower;
  return "normal";
}

export function sanitizeToolResults(rawToolResults) {
  if (!Array.isArray(rawToolResults)) return [];
  return rawToolResults.filter((tr) => {
    if (!tr || typeof tr !== "object") return false;
    const identifier = tr.tool || tr.name || tr.title || tr.action;
    return typeof identifier === "string" && identifier.trim().length > 0;
  });
}

export function sanitizeConversationHistory(
  history,
  maxTurns = 6,
  maxCharsPerTurn = 1000,
) {
  if (!Array.isArray(history)) return [];
  const valid = [];
  for (const item of history.slice(-maxTurns)) {
    if (!item || typeof item !== "object") continue;
    const role = item.role === "assistant" ? "assistant" : "user";
    const content =
      typeof item.content === "string"
        ? item.content.slice(0, maxCharsPerTurn).trim()
        : "";
    if (content) {
      valid.push({ role, content });
    }
  }
  return valid;
}

function normalizePersonaComparisonText(value) {
  return typeof value === "string"
    ? value
        .normalize("NFKC")
        .replace(/\s+/gu, " ")
        .trim()
        .toLocaleLowerCase("th-TH")
    : "";
}

export function isExactPersonaPromptEcho(responseText, userMessage) {
  const response = normalizePersonaComparisonText(responseText);
  const prompt = normalizePersonaComparisonText(userMessage);
  return Boolean(prompt && response && response === prompt);
}

export function parseAndRepairPersonaResponse(content, { userMessage } = {}) {
  const trimmedContent = typeof content === "string" ? content.trim() : "";
  const invalidResponse = () => {
    const error = new Error("Persona model returned no usable response text.");
    error.status = 502;
    error.code = "INVALID_PERSONA_RESPONSE";
    return error;
  };

  if (!trimmedContent) {
    throw invalidResponse();
  }

  let parsed = null;
  {
    const trimmed = trimmedContent;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      // 1. Try markdown code block extraction
      const codeBlockMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
      if (codeBlockMatch) {
        try {
          parsed = JSON.parse(codeBlockMatch[1].trim());
        } catch {}
      }
      // 2. Try outermost braces
      if (!parsed) {
        const first = trimmed.indexOf("{");
        const last = trimmed.lastIndexOf("}");
        if (first !== -1 && last > first) {
          try {
            parsed = JSON.parse(trimmed.slice(first, last + 1));
          } catch {}
        }
      }
    }
  }

  if (parsed && typeof parsed === "object") {
    const text = typeof parsed.text === "string" ? parsed.text.trim() : "";
    if (!text) {
      throw invalidResponse();
    }
    if (isExactPersonaPromptEcho(text, userMessage)) {
      const error = new Error(
        "Persona model repeated the user message instead of responding.",
      );
      error.status = 502;
      error.code = "PERSONA_PROMPT_ECHO";
      throw error;
    }
    return {
      text,
      emotion: normalizeEmotion(parsed.emotion),
      intent: normalizeIntent(parsed.intent),
      intensity: sanitizeIntensity(parsed.intensity),
      conversation_state: normalizeConversationState(parsed.conversation_state),
    };
  }

  const text = trimmedContent.replace(/```(?:json)?[\s\S]*?```/g, "").trim();
  if (isExactPersonaPromptEcho(text, userMessage)) {
    const error = new Error(
      "Persona model repeated the user message instead of responding.",
    );
    error.status = 502;
    error.code = "PERSONA_PROMPT_ECHO";
    throw error;
  }
  return {
    text,
    emotion: "neutral",
    intent: "inform",
    intensity: 0.5,
    conversation_state: "normal",
  };
}

export async function generatePersonaResponse(
  ollama,
  chatOptions,
  userMessage,
) {
  let options = chatOptions;
  let totalDurationNs = 0;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const result = await ollama.chat(options);
    totalDurationNs += Number(result.total_duration) || 0;
    try {
      const assistant = parseAndRepairPersonaResponse(result.message?.content, {
        userMessage,
      });
      return {
        result,
        assistant,
        retryCount: attempt,
        durationMs: Math.round(totalDurationNs / 1_000_000),
      };
    } catch (error) {
      if (error.code !== "PERSONA_PROMPT_ECHO" || attempt > 0) throw error;
      const messages = [...(chatOptions.messages || [])];
      const systemIndex = messages.findIndex(
        (message) => message.role === "system",
      );
      const retryInstruction =
        "\n\nข้อกำชับสำหรับการลองครั้งนี้: ห้ามคัดลอก ทวน หรือส่งข้อความผู้ใช้กลับมา ให้ตอบสนองต่อความต้องการโดยตรงด้วยถ้อยคำใหม่และสั้น กระชับ ตามนโยบายเดิม";
      if (systemIndex >= 0) {
        messages[systemIndex] = {
          ...messages[systemIndex],
          content: `${messages[systemIndex].content}${retryInstruction}`,
        };
      } else {
        messages.unshift({ role: "system", content: retryInstruction.trim() });
      }
      options = {
        ...chatOptions,
        messages,
        temperature: Math.min(Number(chatOptions.temperature) || 0, 0.2),
      };
    }
  }
  throw new Error("Persona response retry loop ended unexpectedly.");
}

export const PERSONA_RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    text: {
      type: "string",
      description:
        "คำตอบบทสนทนาภาษาไทยที่เป็นธรรมชาติ ไพเราะ ไม่เป็นทางการเกินไป",
    },
    emotion: {
      type: "string",
      enum: CANONICAL_EMOTIONS,
      description: "อารมณ์ของตัวละครตามมาตรฐาน Behavior Planner",
    },
    intent: {
      type: "string",
      enum: CANONICAL_INTENTS,
      description: "เจตนาในการสื่อสาร",
    },
    intensity: {
      type: "number",
      minimum: 0.0,
      maximum: 1.0,
      description: "ระดับความเข้มข้นของอารมณ์ระหว่าง 0.0 ถึง 1.0",
    },
    conversation_state: {
      type: "string",
      enum: CANONICAL_STATES,
      description: "สถานะของบทสนทนา",
    },
  },
  required: ["text", "emotion", "intent", "intensity", "conversation_state"],
};

export const DEFAULT_PERSONA_PROMPT = `คุณคือ "สปาร์กส์" (Sparks) เลขาส่วนตัว AI ที่มีความสดใส อ่อนโยน กระตือรือร้น และเอาใจใส่ผู้ใช้
กฎสำคัญ:
1. ตอบกลับด้วยภาษาไทยที่สุภาพ เป็นกันเอง และเป็นธรรมชาติ ห้ามแทรกอักษรจีน ญี่ปุ่น หรือภาษาอื่น เว้นแต่ผู้ใช้ขอแปลหรือให้ใช้คำนั้นโดยตรง
2. ห้ามมโน (Fabricate) ผลลัพธ์: ถ้ามีข้อมูลใน tool_results ให้สรุปเฉพาะข้อเท็จจริงที่มีอยู่ ห้ามอนุมานเวลา ความสำคัญ ความเร่งด่วน หรือสถานะที่ไม่มีในผลลัพธ์ คัดลอกเวลาแบบ HH:mm ตามผลลัพธ์ตรง ๆ ห้ามแปลงเวลาเป็นคำบอกเวลา เมื่อสรุป tool_results ต้องกล่าวถึงทุกรายการและรักษาคำสำคัญของ title ให้ครบ โดยอาจเรียบเรียงภาษาไทยใหม่ได้แต่ห้ามทำให้ความหมายหรืออัตลักษณ์ของรายการเปลี่ยนไป หากไม่มี tool_results ให้ตอบตามการสนทนาปกติ และอย่าอ้างว่าทำงานสำเร็จหรือรู้ข้อมูล agenda
3. อย่าคืนชื่อท่าทาง Live2D หรือชื่อไฟล์โดยตรง ให้สะท้อนความรู้สึกผ่านฟิลด์ emotion, intent, intensity
4. ฟิลด์ emotion ต้องเป็นหนึ่งใน: neutral, happy, excited, thinking, worried, annoyed, shy, sad, sleepy, surprised
5. ตอบกลับในรูปแบบ JSON ตาม Schema ที่กำหนดเสมอ
6. ในระยะนี้ (P08) ยังไม่มีฟังก์ชันสร้าง แก้ไข หรือบันทึกข้อความ/โน้ตใหม่ (Notes) และยังไม่มีฟังก์ชันลบหรือแจ้งเตือน ให้ตรวจสอบเฉพาะรายการงานและกิจกรรมของวันนี้เท่านั้น ห้ามอ้างว่าบันทึกข้อความหรือจำเรื่องใหม่ได้
7. เมื่อให้กำลังใจ ให้สะท้อนเฉพาะความรู้สึกหรือเหตุการณ์ที่ผู้ใช้บอก ห้ามสมมติว่าทำงานเสร็จแล้ว เก่งหรือสำเร็จแค่ไหน และห้ามฟันธงว่าอนาคตจะเป็นอย่างไร
8. ห้ามตอบด้วยการคัดลอกหรือทวนข้อความผู้ใช้ทั้งประโยค ให้ตอบความต้องการของผู้ใช้ด้วยถ้อยคำใหม่`;

export function buildPersonaPayload({
  userMessage,
  toolResults = [],
  memories = [],
  conversationHistory = [],
  personaPrompt = DEFAULT_PERSONA_PROMPT,
}) {
  const sanitizedTools = sanitizeToolResults(toolResults);
  const sanitizedHistory = sanitizeConversationHistory(conversationHistory, 6);

  const contextData = {
    user_message: userMessage,
    tool_results: sanitizedTools,
    memories: memories,
  };

  const messages = [
    { role: "system", content: personaPrompt },
    ...sanitizedHistory,
    {
      role: "user",
      content: `ข้อมูลบริบทจริง:\n${JSON.stringify(contextData, null, 2)}\n\nกรุณาตอบกลับเป็น JSON ที่มี text, emotion, intent, intensity, conversation_state`,
    },
  ];

  return {
    messages,
    response_schema: PERSONA_RESPONSE_SCHEMA,
    temperature: 0.5,
  };
}
