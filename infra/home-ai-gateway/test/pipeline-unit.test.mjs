import assert from "node:assert/strict";
import test from "node:test";
import { routeIntent } from "../src/router.mjs";
import { getDynamicToolSchemas, ALL_TOOLS } from "../src/tools-registry.mjs";
import {
  buildPersonaPayload,
  PERSONA_RESPONSE_SCHEMA,
  parseAndRepairPersonaResponse,
  normalizeEmotion,
  sanitizeIntensity,
  sanitizeToolResults,
  sanitizeConversationHistory,
} from "../src/persona-engine.mjs";
import { createGatewayApp } from "../src/app.mjs";

test("Intent Router: correctly classifies conversational, simple tool, and complex tool intents", () => {
  // 1. Chitchat
  const r1 = routeIntent("สวัสดีตอนเช้า สบายดีไหม");
  assert.equal(r1.intent, "conversation");

  const r2 = routeIntent("วันนี้เหนื่อยจังเลย ขอกำลังใจหน่อย");
  assert.equal(r2.intent, "conversation");

  // 2. Simple Tool requests
  const r3 = routeIntent("ช่วยเพิ่มงาน 'ซื้อผลไม้' ให้หน่อย");
  assert.equal(r3.intent, "tool");
  assert.ok(r3.domains.includes("tasks"));

  const r4 = routeIntent("เปิดดูปฏิทินพรุ่งนี้มีนัดอะไรบ้าง");
  assert.equal(r4.intent, "tool");
  assert.ok(r4.domains.includes("calendar"));

  const r5 = routeIntent("จดบันทึกไอเดียใหม่ให้ที");
  assert.equal(r5.intent, "tool");
  assert.ok(r5.domains.includes("notes"));

  // 3. Complex conditional tool request
  const r6 = routeIntent("ดูตารางฉันพรุ่งนี้ ถ้าว่างหลังบ่ายสองให้นัดประชุมทีม แต่ห้ามชนวิชาเรียน");
  assert.equal(r6.intent, "complex_tool");
  assert.ok(r6.domains.includes("calendar"));
});

test("Dynamic Tool Schemas: loads domain-specific schemas to minimize context", () => {
  const taskSchemas = getDynamicToolSchemas(["tasks"]);
  assert.equal(taskSchemas.length, ALL_TOOLS.tasks.length);
  assert.ok(taskSchemas.some((t) => t.function.name === "create_task"));
  assert.ok(!taskSchemas.some((t) => t.function.name === "create_event"));

  const calendarSchemas = getDynamicToolSchemas(["calendar"]);
  assert.equal(calendarSchemas.length, ALL_TOOLS.calendar.length);
  assert.ok(calendarSchemas.some((t) => t.function.name === "create_event"));

  const all = getDynamicToolSchemas([]);
  assert.equal(
    all.length,
    ALL_TOOLS.tasks.length + ALL_TOOLS.calendar.length + ALL_TOOLS.notes.length + (ALL_TOOLS.reminders?.length || 0),
  );
});

test("Persona Engine: generates structured payload with verified tool results and memory", () => {
  const payload = buildPersonaPayload({
    userMessage: "พรุ่งนี้มีนัดอะไรบ้าง",
    toolResults: [{ title: "ประชุมทีม", start_at: "2026-10-09T10:00:00+07:00" }],
    memories: ["ผู้ใช้ชอบเตรียมตัวล่วงหน้า 15 นาที"],
  });

  assert.ok(payload.messages.length >= 2);
  assert.equal(payload.response_schema, PERSONA_RESPONSE_SCHEMA);
  assert.ok(payload.messages.some((m) => m.content.includes("ประชุมทีม")));
  assert.ok(payload.messages.some((m) => m.content.includes("ชอบเตรียมตัวล่วงหน้า")));
  assert.match(payload.messages[0].content, /ห้ามแทรกอักษรจีน/);
  assert.match(payload.messages[0].content, /คัดลอกเวลาแบบ HH:mm/);
  assert.match(payload.messages[0].content, /ห้ามสมมติว่าทำงานเสร็จแล้ว/);
});

test("Pipeline HTTP Endpoints: /v1/router/intent responds with classification", async () => {
  const testToken = "pipeline-test-token-888";
  const { server } = createGatewayApp({
    port: 0,
    host: "127.0.0.1",
    gatewayToken: testToken,
    ollamaBaseUrl: "http://127.0.0.1:11434",
    defaultModel: "qwen2.5-coder:7b",
    allowedModels: ["qwen2.5-coder:7b"],
    numGpu: 0,
    timeoutMs: 5000,
    maxBodyBytes: 10240,
    maxConcurrentRequests: 1,
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  const headers = {
    Authorization: `Bearer ${testToken}`,
    "Content-Type": "application/json",
  };

  try {
    const res = await fetch(`${baseUrl}/v1/router/intent`, {
      method: "POST",
      headers,
      body: JSON.stringify({ message: "ช่วยเตือนงานส่งรายงานหน่อย" }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.intent, "tool");
    assert.ok(data.domains.includes("tasks") || data.domains.includes("reminders"));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("Persona Engine: schema repair strips markdown fences and repairs malformed JSON (AI04)", () => {
  // 1. JSON wrapped in markdown code fence with unknown emotion
  const rawMarkdown = "```json\n{\n  \"text\": \"สร้างงานเสร็จแล้วค่ะ!\",\n  \"emotion\": \"cheerful\",\n  \"intent\": \"confirm\",\n  \"intensity\": 1.4,\n  \"conversation_state\": \"normal\"\n}\n```";
  const repaired1 = parseAndRepairPersonaResponse(rawMarkdown);
  assert.equal(repaired1.text, "สร้างงานเสร็จแล้วค่ะ!");
  assert.equal(repaired1.emotion, "happy"); // cheerful mapped to happy
  assert.equal(repaired1.intent, "confirm");
  assert.equal(repaired1.intensity, 1.0); // clamped to 1.0
  assert.equal(repaired1.conversation_state, "normal");

  // 2. Extraneous text before and after JSON
  const withPreamble = "นี่คือผลลัพธ์: {\"text\": \"เข้าใจแล้วค่ะ\", \"emotion\": \"focused\", \"intent\": \"inform\", \"intensity\": 0.6, \"conversation_state\": \"focused\"} ขอบคุณค่ะ";
  const repaired2 = parseAndRepairPersonaResponse(withPreamble);
  assert.equal(repaired2.text, "เข้าใจแล้วค่ะ");
  assert.equal(repaired2.emotion, "thinking"); // focused mapped to thinking
  assert.equal(repaired2.intensity, 0.6);

  // 3. Complete non-JSON garbage fallback
  const nonJson = "สวัสดี ขอโทษด้วยนะระบบมีปัญหา";
  const repaired3 = parseAndRepairPersonaResponse(nonJson);
  assert.equal(repaired3.text, "สวัสดี ขอโทษด้วยนะระบบมีปัญหา");
  assert.equal(repaired3.emotion, "neutral");
  assert.equal(repaired3.intensity, 0.5);
});

test("Persona Engine: rejects empty or textless model output instead of echoing the user prompt", () => {
  assert.throws(
    () => parseAndRepairPersonaResponse(""),
    (error) => error.code === "INVALID_PERSONA_RESPONSE" && error.status === 502,
  );
  assert.throws(
    () => parseAndRepairPersonaResponse('{"text":"  ","emotion":"neutral"}'),
    (error) => error.code === "INVALID_PERSONA_RESPONSE" && error.status === 502,
  );
});

test("Persona Engine: normalizes emotions to canonical list matching Behavior Planner", () => {
  assert.equal(normalizeEmotion("happy"), "happy");
  assert.equal(normalizeEmotion("thinking"), "thinking");
  assert.equal(normalizeEmotion("annoyed"), "annoyed");
  assert.equal(normalizeEmotion("cheerful"), "happy");
  assert.equal(normalizeEmotion("angry"), "annoyed");
  assert.equal(normalizeEmotion("relaxed"), "neutral");
  assert.equal(normalizeEmotion("apologetic"), "worried");
  assert.equal(normalizeEmotion("unknown_emotion_xyz"), "neutral");
  assert.equal(normalizeEmotion(null), "neutral");
});

test("Persona Engine: sanitizes intensity and clamps between 0.0 and 1.0", () => {
  assert.equal(sanitizeIntensity(0.75), 0.75);
  assert.equal(sanitizeIntensity("0.8"), 0.8);
  assert.equal(sanitizeIntensity(2.5), 1.0);
  assert.equal(sanitizeIntensity(-0.3), 0.0);
  assert.equal(sanitizeIntensity("invalid"), 0.5);
});

test("Persona Engine: sanitizes tool results and drops fabricated items (AI02)", () => {
  const mixedResults = [
    { tool: "create_task", success: true, data: { id: "1" } },
    "fabricated_string_not_an_object",
    null,
    {},
    { name: "get_events", data: [] },
  ];
  const sanitized = sanitizeToolResults(mixedResults);
  assert.equal(sanitized.length, 2);
  assert.equal(sanitized[0].tool, "create_task");
  assert.equal(sanitized[1].name, "get_events");
});

test("Persona Engine: sanitizes conversation history turns and limits lengths", () => {
  const history = [
    { role: "user", content: "สวัสดี" },
    { role: "assistant", content: "สวัสดีค่ะ มีอะไรให้ช่วยไหมคะ" },
    { role: "system", content: "ignored role" }, // normalized to user or handled
    { role: "user", content: "x".repeat(2000) }, // truncated to 1000
    null,
  ];
  const sanitized = sanitizeConversationHistory(history, 6, 1000);
  assert.equal(sanitized.length, 4);
  assert.ok(sanitized[3].content.length <= 1000);
});
