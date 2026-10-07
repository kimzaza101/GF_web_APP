import assert from "node:assert/strict";
import test from "node:test";
import { routeIntent } from "../src/router.mjs";
import { getDynamicToolSchemas, ALL_TOOLS } from "../src/tools-registry.mjs";
import { buildPersonaPayload, PERSONA_RESPONSE_SCHEMA } from "../src/persona-engine.mjs";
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
    ALL_TOOLS.tasks.length + ALL_TOOLS.calendar.length + ALL_TOOLS.notes.length,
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
