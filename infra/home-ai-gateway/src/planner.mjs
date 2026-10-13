/**
 * Planner Engine (Section 2.1, 2.2, 4, 16 of ai_assistant_architecture_v1.md)
 * Implements Fast Tool Planner and Deep Multi-step Planner
 */

import { getDynamicToolSchemas } from "./tools-registry.mjs";

export const FAST_PLANNER_SYSTEM_PROMPT = `You are a deterministic tool planner.
Do not roleplay.
Do not produce conversational responses.
Select the minimum required tools.
Return only valid structured tool calls.
Never invent parameter values. If a required parameter is missing from the request, do not guess.`;

export const DEEP_PLANNER_SYSTEM_PROMPT = `You are a multi-step task and reasoning planner for an AI assistant.
Analyze the user request, constraints, and current context.
Break down complex requests into ordered execution steps and required tool calls.
When an available tool can fulfill a requested action, invoke it using native tool calling.
Do not describe tool calls only in prose, tables, or code blocks.
Do not fabricate tool results.`;

export class PlannerEngine {
  constructor(ollamaClient, config) {
    this.ollama = ollamaClient;
    this.fastModel =
      config.plannerModel || config.defaultModel || "qwen2.5-coder:7b";
    this.deepModel = config.deepModel || "qwen3.5:9b";
    this.numCtx = config.numCtx || 8192;
    this.numPredict = config.numPredict || 1024;
  }

  async planFast({
    message,
    domains = [],
    customTools = null,
    modelOverride = null,
    signal = null,
  }) {
    if (!message || typeof message !== "string" || !message.trim()) {
      throw new Error("Message is required for tool planning.");
    }

    const tools =
      Array.isArray(customTools) && customTools.length > 0
        ? customTools
        : getDynamicToolSchemas(domains);

    const messages = [
      { role: "system", content: FAST_PLANNER_SYSTEM_PROMPT },
      { role: "user", content: message.trim() },
    ];

    const result = await this.ollama.chat({
      model: modelOverride || this.fastModel,
      messages,
      tools,
      think: false,
      temperature: 0.1,
      numCtx: this.numCtx,
      numPredict: Math.min(this.numPredict, 512),
      signal,
    });

    const toolCalls = result.message?.tool_calls || [];

    return {
      requires_tool_execution: toolCalls.length > 0,
      tool_calls: toolCalls,
      model_used: result.model,
      raw_content: result.message?.content || "",
      duration_ms: Math.round((result.total_duration || 0) / 1000000),
    };
  }

  async planDeep({
    message,
    context = {},
    availableTools = null,
    modelOverride = null,
    signal = null,
  }) {
    if (!message || typeof message !== "string" || !message.trim()) {
      throw new Error("Message is required for deep planning.");
    }

    const tools =
      Array.isArray(availableTools) && availableTools.length > 0
        ? availableTools
        : getDynamicToolSchemas();

    const messages = [
      { role: "system", content: DEEP_PLANNER_SYSTEM_PROMPT },
      {
        role: "user",
        content: `บริบทปัจจุบัน:\n${JSON.stringify(context, null, 2)}\n\nคำขอของผู้ใช้: "${message.trim()}"\n\nวางแผนขั้นตอนและระบุ tool calls ที่ต้องใช้`,
      },
    ];

    const result = await this.ollama.chat({
      model: modelOverride || this.deepModel,
      messages,
      tools,
      think: false,
      temperature: 0.2,
      numCtx: this.numCtx,
      numPredict: this.numPredict,
      signal,
    });

    return {
      plan_type: "deep",
      requires_tool_execution: (result.message?.tool_calls || []).length > 0,
      tool_calls: result.message?.tool_calls || [],
      plan_explanation: result.message?.content || "",
      model_used: result.model,
      duration_ms: Math.round((result.total_duration || 0) / 1000000),
    };
  }
}
