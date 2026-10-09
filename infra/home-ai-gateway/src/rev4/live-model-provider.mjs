/**
 * Live Ollama Model Provider for Rev4 AI Core
 *
 * Implements real streaming and planning using:
 * - Persona: scb10x/llama3.1-typhoon2-8b-instruct
 * - Planner: qwen3.5:4b
 * - Embeddings: embeddinggemma:latest
 */

import { ModelProvider } from "./model-provider.mjs";
import { ValidationError } from "./contracts.mjs";

export class LiveModelProvider extends ModelProvider {
  constructor(ollamaClient, config = {}) {
    super();
    let cfg = config;
    if (ollamaClient && typeof ollamaClient === "object" && !ollamaClient.baseUrl && (ollamaClient.ollamaBaseUrl || ollamaClient.personaModel)) {
      cfg = ollamaClient;
      this.ollama = { baseUrl: ollamaClient.ollamaBaseUrl || "http://127.0.0.1:11434" };
    } else {
      this.ollama = ollamaClient || { baseUrl: "http://127.0.0.1:11434" };
    }
    this.personaModel = cfg.personaModel || "scb10x/llama3.1-typhoon2-8b-instruct";
    this.plannerModel = cfg.plannerModel || "qwen3.5:4b";
    this.embeddingModel = cfg.embeddingModel || "embeddinggemma:latest";
    this.numCtx = cfg.numCtx || 8192;
    this.numPredict = cfg.numPredict || 1024;
  }

  streamPersona(messages, options = {}) {
    return this.streamText({ messages, ...options });
  }

  async *streamText({ prompt, messages = [], signal = null }) {
    if (signal?.aborted) {
      throw new ValidationError("RUN_CANCELLED", "Model inference cancelled.");
    }

    const formattedMessages = messages.map((m) => ({
      role: m.role,
      content: m.text || m.content || "",
    }));

    const url = `${this.ollama.baseUrl}/api/chat`;
    const body = {
      model: this.personaModel,
      messages: formattedMessages,
      stream: true,
      options: {
        num_ctx: this.numCtx,
        num_predict: this.numPredict,
        temperature: 0.3,
      },
    };

    let response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal,
      });
    } catch (err) {
      if (err.name === "AbortError" || signal?.aborted) {
        throw new ValidationError("RUN_CANCELLED", "Model inference aborted.");
      }
      throw new ValidationError("MODEL_UNAVAILABLE", `Could not connect to Ollama: ${err.message}`);
    }

    if (!response.ok) {
      const errText = await response.text();
      throw new ValidationError("MODEL_UNAVAILABLE", `Ollama chat returned ${response.status}: ${errText}`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = "";

    try {
      while (true) {
        if (signal?.aborted) {
          throw new ValidationError("RUN_CANCELLED", "Stream cancelled by caller.");
        }

        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;

          try {
            const parsed = JSON.parse(trimmed);
            if (parsed.message?.content) {
              const content = parsed.message.content;
              // Clean any accidental thinking tags
              const cleaned = content.replace(/<think>[\s\S]*?<\/think>/gu, "");
              if (cleaned) {
                yield cleaned;
              }
            }
          } catch {
            // Ignore malformed NDJSON chunks
          }
        }
      }
    } finally {
      reader.releaseLock();
    }
  }

  async planTool({ message, allowedTools = [], signal = null }) {
    if (signal?.aborted) {
      throw new ValidationError("RUN_CANCELLED", "Tool planning cancelled.");
    }

    if (allowedTools.length === 0) return null;

    // Convert ToolDefinitions to Ollama tool format
    const tools = allowedTools.map((t) => ({
      type: "function",
      function: {
        name: t.publicName,
        description: t.publicName === "get_today_agenda" ? "ดูรายการสิ่งที่ต้องทำและนัดหมายวันนี้" : t.publicName,
        parameters: t.argumentsSchema || { type: "object", properties: {} },
      },
    }));

    const url = `${this.ollama.baseUrl}/api/chat`;
    const body = {
      model: this.plannerModel,
      messages: [
        {
          role: "system",
          content: "You are a tool planner. If the user asks about today's tasks or schedule, call get_today_agenda. Return only the function call.",
        },
        { role: "user", content: message },
      ],
      tools,
      stream: false,
      options: {
        temperature: 0.1,
        num_predict: 256,
      },
    };

    let response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal,
      });
    } catch (err) {
      if (err.name === "AbortError" || signal?.aborted) {
        throw new ValidationError("RUN_CANCELLED", "Planning aborted.");
      }
      throw new ValidationError("MODEL_UNAVAILABLE", `Ollama planner unreachable: ${err.message}`);
    }

    if (!response.ok) {
      throw new ValidationError("MODEL_UNAVAILABLE", `Ollama planner returned ${response.status}`);
    }

    const data = await response.json();
    const calls = data.message?.tool_calls;
    if (Array.isArray(calls) && calls.length > 0) {
      const call = calls[0].function;
      let args = {};
      try {
        args = typeof call.arguments === "string" ? JSON.parse(call.arguments) : call.arguments || {};
      } catch {
        args = {};
      }

      return {
        publicName: call.name,
        executorKey: call.name === "get_today_agenda" ? "agenda.today.read" : call.name,
        arguments: args,
      };
    }

    return null;
  }

  async embed({ text, signal = null }) {
    if (signal?.aborted) {
      throw new ValidationError("RUN_CANCELLED", "Embedding cancelled.");
    }

    const url = `${this.ollama.baseUrl}/api/embeddings`;
    const body = {
      model: this.embeddingModel,
      prompt: text,
    };

    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });

    if (!res.ok) {
      throw new ValidationError("MODEL_UNAVAILABLE", `Embedding failed: ${res.status}`);
    }

    const data = await res.json();
    return data.embedding;
  }
}
