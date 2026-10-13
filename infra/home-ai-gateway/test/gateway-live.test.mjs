import assert from "node:assert/strict";
import test from "node:test";
import { createGatewayApp } from "../src/app.mjs";

test("Live G07: Home AI Gateway live integration with Ollama", async () => {
  const testToken = "g07-live-secret-token-2026";
  const { server } = createGatewayApp({
    port: 0,
    host: "127.0.0.1",
    gatewayToken: testToken,
    ollamaBaseUrl: "http://127.0.0.1:11434",
    defaultModel: "qwen2.5-coder:7b",
    allowedModels: [
      "qwen2.5-coder:7b",
      "qwen3.5:9b",
      "qwen3:4b",
      "qwen2.5-coder:1.5b",
    ],
    numGpu: 0,
    timeoutMs: 60000,
    maxBodyBytes: 262144,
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
    // 1. Live Health Check
    const healthRes = await fetch(`${baseUrl}/health`);
    assert.equal(healthRes.status, 200, "Health check should succeed");
    const health = await healthRes.json();
    assert.equal(health.status, "ok");
    assert.equal(health.ollama.status, "connected");
    assert.equal(health.ollama.model_inventory_checked, false);
    console.log(
      "Health check verified: Ollama reachable at version",
      health.ollama.version,
    );

    // 2. Chat Completion & Latency (Warm vs Cold measurement)
    const t0 = Date.now();
    const chatRes = await fetch(`${baseUrl}/v1/chat`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: "qwen2.5-coder:7b",
        messages: [
          { role: "system", content: "คุณคือเลขา AI ตอบสั้นกระชับ" },
          { role: "user", content: "สวัสดี ตอนนี้คุณพร้อมทำงานไหม" },
        ],
        temperature: 0.3,
      }),
    });
    const duration1 = Date.now() - t0;
    assert.equal(chatRes.status, 200);
    const chatData = await chatRes.json();
    assert.ok(chatData.message);
    assert.ok(chatData.message.content.length > 0);
    console.log(
      `Chat round 1 latency: ${duration1}ms. Reply: "${chatData.message.content.trim()}"`,
    );

    // Second request (Warm)
    const t1 = Date.now();
    const chatRes2 = await fetch(`${baseUrl}/v1/chat`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: "qwen2.5-coder:7b",
        messages: [{ role: "user", content: "ตอบเลข 42 คำเดียว" }],
        temperature: 0.1,
      }),
    });
    const duration2 = Date.now() - t1;
    assert.equal(chatRes2.status, 200);
    const chatData2 = await chatRes2.json();
    assert.ok(chatData2.message.content.length > 0);
    console.log(
      `Chat round 2 (Warm) latency: ${duration2}ms. Reply: "${chatData2.message.content.trim()}"`,
    );

    // 3. Tool Calling Verification (Thai task creation request)
    const tools = [
      {
        type: "function",
        function: {
          name: "create_task",
          description: "สร้างงานใหม่ในระบบ To-do",
          parameters: {
            type: "object",
            properties: {
              title: { type: "string", description: "ชื่องาน" },
              priority: { type: "string", enum: ["low", "medium", "high"] },
            },
            required: ["title"],
          },
        },
      },
    ];

    const toolChatRes = await fetch(`${baseUrl}/v1/chat`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: "qwen2.5-coder:7b",
        messages: [
          {
            role: "user",
            content:
              "ช่วยสร้างงานชื่อว่า 'เตรียมเอกสารงบประมาณ' ระดับความสำคัญ high ให้หน่อย",
          },
        ],
        tools,
        temperature: 0.2,
      }),
    });

    assert.equal(toolChatRes.status, 200);
    const toolChatData = await toolChatRes.json();
    const toolCalls = toolChatData.message.tool_calls;
    assert.ok(
      Array.isArray(toolCalls) && toolCalls.length > 0,
      "Tool calls must be returned",
    );
    const firstCall = toolCalls[0];
    const func = firstCall.function;
    assert.equal(func.name, "create_task");
    const args =
      typeof func.arguments === "string"
        ? JSON.parse(func.arguments)
        : func.arguments;
    assert.ok(
      args.title.includes("งบประมาณ") || args.title.includes("เตรียมเอกสาร"),
    );
    console.log("Tool calling verified successfully:", func.name, args);

    // 4. Structured Output Verification (JSON Schema)
    const jsonSchema = {
      type: "object",
      properties: {
        summary: { type: "string" },
        urgent: { type: "boolean" },
      },
      required: ["summary", "urgent"],
    };

    const structuredRes = await fetch(`${baseUrl}/v1/chat`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: "qwen2.5-coder:7b",
        messages: [
          {
            role: "user",
            content:
              "ลูกค้าร้องเรียนเรื่องระบบล่มด่วน ต้องรีบแก้ สรุปเป็น JSON",
          },
        ],
        response_schema: jsonSchema,
        temperature: 0.2,
      }),
    });

    assert.equal(structuredRes.status, 200);
    const structuredData = await structuredRes.json();
    const content = structuredData.message.content;
    const parsedStructured = JSON.parse(content);
    assert.ok(typeof parsedStructured.summary === "string");
    assert.ok(typeof parsedStructured.urgent === "boolean");
    console.log("Structured output verified successfully:", parsedStructured);

    // 5. Concurrency Busy Guard Verification
    // Launch two requests simultaneously with maxConcurrentRequests = 1
    const p1 = fetch(`${baseUrl}/v1/chat`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: "qwen2.5-coder:7b",
        messages: [{ role: "user", content: "นับ 1 ถึง 5" }],
      }),
    });
    // Immediately fire second request
    const p2 = fetch(`${baseUrl}/v1/chat`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: "qwen2.5-coder:7b",
        messages: [{ role: "user", content: "นับ 1 ถึง 5" }],
      }),
    });

    const [r1, r2] = await Promise.all([p1, p2]);
    const statuses = [r1.status, r2.status];
    // One must succeed (200), and the overlapping one must get 429
    assert.ok(statuses.includes(200), "One request must succeed");
    assert.ok(
      statuses.includes(429),
      "Overlapping concurrent request must receive 429 BUSY",
    );
    console.log("Concurrency busy guard verified: statuses =", statuses);

    // 6. Live Memory Embedding Verification
    const embedRes = await fetch(`${baseUrl}/v1/embeddings/embed`, {
      method: "POST",
      headers,
      body: JSON.stringify({ input: "ความจำเรื่องงานนัดหมายสำคัญ" }),
    });
    assert.equal(embedRes.status, 200);
    const embedData = await embedRes.json();
    assert.equal(embedData.dimensions, 768);
    assert.ok(Array.isArray(embedData.embedding));
    console.log("Memory Embedding verified successfully: 768 dimensions");

    // 7. Live Fast Planner Endpoint Verification
    const planRes = await fetch(`${baseUrl}/v1/planner/plan`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        message: "ช่วยสร้างงาน ส่งรายงานยอดขาย ด่วน high",
        domains: ["tasks"],
      }),
    });
    assert.equal(planRes.status, 200);
    const planData = await planRes.json();
    assert.ok(planData.tool_calls.length > 0);
    assert.equal(planData.tool_calls[0].function.name, "create_task");
    // 8. Live Persona Synthesis over Verified Tool Results (G08 requirement)
    const personaRes = await fetch(`${baseUrl}/v1/persona/speak`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        user_message: "ช่วยสร้างงาน ส่งรายงานยอดขาย ให้หน่อย",
        tool_results: [
          {
            tool: "create_task",
            success: true,
            data: { id: "t-1", title: "ส่งรายงานยอดขาย", priority: "high" },
          },
        ],
        memories: ["ผู้ใช้ชอบข้อความสั้นกระชับ"],
      }),
    });
    assert.equal(personaRes.status, 200);
    const personaData = await personaRes.json();
    assert.ok(personaData.assistant);
    assert.ok(personaData.assistant.text.length > 0);
    assert.ok(
      [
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
      ].includes(personaData.assistant.emotion),
      `Emotion '${personaData.assistant.emotion}' must be canonical`,
    );
    assert.ok(
      typeof personaData.assistant.intensity === "number" &&
        personaData.assistant.intensity >= 0 &&
        personaData.assistant.intensity <= 1,
    );
    console.log(
      "Live Persona output verified successfully (G08):",
      personaData.assistant,
    );

    // 9. Live Multi-turn Conversation & Assistant Pipeline (G08 requirement)
    const chatPipelineRes = await fetch(`${baseUrl}/v1/assistant/chat`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        message: "วันนี้เหนื่อยจังเลย",
        conversation_history: [
          { role: "user", content: "สวัสดี สปาร์กส์" },
          {
            role: "assistant",
            content: "สวัสดีค่ะ วันนี้มีอะไรให้สปาร์กส์ช่วยไหมคะ",
          },
        ],
      }),
    });
    assert.equal(chatPipelineRes.status, 200);
    const chatPipelineData = await chatPipelineRes.json();
    assert.equal(chatPipelineData.intent, "conversation");
    assert.ok(chatPipelineData.assistant.text.length > 0);
    assert.ok(
      [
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
      ].includes(chatPipelineData.assistant.emotion),
      `Emotion '${chatPipelineData.assistant.emotion}' must be canonical`,
    );
    console.log(
      "Live Multi-turn Assistant Chat verified successfully (G08):",
      chatPipelineData.assistant.text,
    );

    console.log(
      "All Live G07 & G08 Home AI Gateway checks PASSED successfully!",
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
