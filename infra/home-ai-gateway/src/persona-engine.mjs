/**
 * Companion Persona Engine (Section 2.3 & 18 of ai_assistant_architecture_v1.md)
 * Synthesizes natural Thai conversation and structured emotion/intent for Live2D & TTS
 */

export const PERSONA_RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    text: { type: "string", description: "คำตอบบทสนทนาภาษาไทยที่เป็นธรรมชาติ ไพเราะ ไม่เป็นทางการเกินไป" },
    emotion: {
      type: "string",
      enum: ["neutral", "happy", "cheerful", "sad", "angry", "surprised", "relaxed"],
      description: "อารมณ์ของตัวละคร",
    },
    intent: {
      type: "string",
      enum: ["greet", "inform", "confirm", "question", "encourage", "tease", "comfort"],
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
      enum: ["normal", "casual", "focused", "playful"],
      description: "สถานะของบทสนทนา",
    },
  },
  required: ["text", "emotion", "intent", "intensity", "conversation_state"],
};

export const DEFAULT_PERSONA_PROMPT = `คุณคือ "สปาร์กส์" (Sparks) เลขาส่วนตัว AI ที่มีความสดใส อ่อนโยน กระตือรือร้น และเอาใจใส่ผู้ใช้
กฎสำคัญ:
1. ตอบกลับเป็นภาษาไทยที่สุภาพ เป็นกันเอง และสละสลวย
2. ห้ามมโน (Fabricate) ผลลัพธ์: ถ้ามีข้อมูลใน tool_results ให้สรุปผลตามความจริง หากไม่มี ให้ตอบตามการสนทนาปกติ
3. อย่าคืนชื่อท่าทาง Live2D หรือชื่อไฟล์โดยตรง ให้สะท้อนความรู้สึกผ่านฟิลด์ emotion, intent, intensity
4. ตอบกลับในรูปแบบ JSON ตาม Schema ที่กำหนดเสมอ`;

export function buildPersonaPayload({
  userMessage,
  toolResults = [],
  memories = [],
  conversationHistory = [],
  personaPrompt = DEFAULT_PERSONA_PROMPT,
}) {
  const contextData = {
    user_message: userMessage,
    tool_results: toolResults,
    memories: memories,
  };

  const messages = [
    { role: "system", content: personaPrompt },
    ...conversationHistory.slice(-6),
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
