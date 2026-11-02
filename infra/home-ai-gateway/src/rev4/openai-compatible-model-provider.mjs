/**
 * OpenAI-compatible Model Provider for Rev4 AI Core
 *
 * Serves the same prompts and response validation as LiveModelProvider from a
 * hosted OpenAI-compatible API (for example Gemini's /v1beta/openai endpoint).
 * Only the wire format differs: requests are translated from the Ollama
 * /api/chat shape and responses are translated back, so CoreRunner behavior is
 * unchanged.
 */

import { LiveModelProvider } from "./live-model-provider.mjs";
import { ValidationError } from "./contracts.mjs";
import {
  buildRemoteMemoryEmbeddingModelKey,
  memoryEmbeddingDimensionsForModelKey,
  normalizeEmbeddingVector,
} from "./memory-embedding-profile.mjs";

const CLASSIFICATION_EMBEDDING_DIMENSIONS = 768;

export function toOpenAIChatBody(
  body,
  reasoningEffort = "",
  disableThinking = false,
) {
  const request = {
    model: body.model,
    messages: (body.messages || []).map((message) => ({
      role: message.role,
      content: message.content ?? "",
    })),
    stream: Boolean(body.stream),
  };
  const options = body.options || {};
  if (Number.isFinite(options.temperature)) {
    request.temperature = options.temperature;
  }
  if (Number.isFinite(options.num_predict)) {
    request.max_tokens = options.num_predict;
  }
  if (Array.isArray(body.tools) && body.tools.length > 0) {
    request.tools = body.tools;
  }
  if (body.format && typeof body.format === "object") {
    request.response_format = {
      type: "json_schema",
      json_schema: { name: "response", schema: body.format },
    };
  }
  if (reasoningEffort) request.reasoning_effort = reasoningEffort;
  // vLLM-style hosts (e.g. Workers AI Gemma/GLM) otherwise spend max_tokens on hidden reasoning.
  if (disableThinking && body.think === false) {
    request.chat_template_kwargs = { enable_thinking: false };
  }
  return request;
}

export function toOllamaChatMessage(data) {
  const message = data?.choices?.[0]?.message || {};
  const result = {
    content: typeof message.content === "string" ? message.content : "",
  };
  if (Array.isArray(message.tool_calls) && message.tool_calls.length > 0) {
    result.tool_calls = message.tool_calls.map((call) => ({
      function: {
        name: call?.function?.name,
        arguments: call?.function?.arguments ?? {},
      },
    }));
  }
  return { message: result };
}

// Converts an OpenAI SSE stream into the NDJSON frames LiveModelProvider parses.
export function sseToOllamaNdjson(sseBody) {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  const reader = sseBody.getReader();

  const frameFor = (line) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) return "";
    const payload = trimmed.slice(5).trim();
    if (!payload || payload === "[DONE]") return "";
    let parsed;
    try {
      parsed = JSON.parse(payload);
    } catch {
      // An unparseable line trips the shared malformed-NDJSON check downstream.
      return "{malformed}\n";
    }
    if (parsed?.error) {
      return `${JSON.stringify({ error: "upstream stream error" })}\n`;
    }
    const content = parsed?.choices?.[0]?.delta?.content;
    return typeof content === "string" && content
      ? `${JSON.stringify({ message: { content } })}\n`
      : "";
  };

  return new ReadableStream({
    async pull(controller) {
      // Keep reading until a frame is ready: a pull that enqueues nothing is
      // not called again, which would stall the consumer.
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          const tail = frameFor(buffer + decoder.decode());
          buffer = "";
          if (tail) controller.enqueue(encoder.encode(tail));
          controller.close();
          return;
        }
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";
        const frames = lines.map(frameFor).join("");
        if (frames) {
          controller.enqueue(encoder.encode(frames));
          return;
        }
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
}

export class OpenAICompatibleModelProvider extends LiveModelProvider {
  constructor(config = {}) {
    super({ ...config, ollamaBaseUrl: "http://127.0.0.1:0" });
    if (!config.apiBaseUrl || !config.apiKey) {
      throw new TypeError(
        "OpenAI-compatible provider requires apiBaseUrl and apiKey.",
      );
    }
    this.apiBaseUrl = config.apiBaseUrl.replace(/\/+$/u, "");
    this.apiKey = config.apiKey;
    this.reasoningEffort = config.reasoningEffort || "";
    this.disableThinking = config.disableThinking === true;
    // Remote calls do not use local RAM/VRAM, so the Ollama guard never applies.
    this.modelResourceGuard = null;
  }

  apiFetch(path, payload, signal) {
    return fetch(`${this.apiBaseUrl}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify(payload),
      signal,
    });
  }

  async fetchChat(body, signal) {
    const response = await this.apiFetch(
      "/chat/completions",
      toOpenAIChatBody(body, this.reasoningEffort, this.disableThinking),
      signal,
    );
    // Non-OK responses keep their status so callers map them to MODEL_UNAVAILABLE.
    if (!response.ok) return response;
    if (body.stream) {
      return new Response(sseToOllamaNdjson(response.body), { status: 200 });
    }
    let data;
    try {
      data = await response.json();
    } catch {
      return new Response("{}", { status: 502 });
    }
    return new Response(JSON.stringify(toOllamaChatMessage(data)), {
      status: 200,
    });
  }

  async embedUnchecked({ text, purpose = "classification", signal = null }) {
    if (signal?.aborted) {
      throw new ValidationError("RUN_CANCELLED", "Embedding cancelled.");
    }
    const isMemoryPurpose = purpose === "query" || purpose === "document";
    const errorCode = isMemoryPurpose
      ? "MEMORY_UNAVAILABLE"
      : "MODEL_UNAVAILABLE";
    if (typeof text !== "string" || !text.trim()) {
      throw new ValidationError(
        "MODEL_UNAVAILABLE",
        "Embedding request is invalid.",
      );
    }
    let expectedKey = "";
    try {
      expectedKey = buildRemoteMemoryEmbeddingModelKey(this.embeddingModel);
    } catch {
      // Reported below for Memory purposes.
    }
    if (isMemoryPurpose && this.memoryEmbeddingModelKey !== expectedKey) {
      throw new ValidationError(
        "MEMORY_UNAVAILABLE",
        "Memory embedding model/profile is not pinned.",
      );
    }
    const dimensions = isMemoryPurpose
      ? memoryEmbeddingDimensionsForModelKey(this.memoryEmbeddingModelKey)
      : CLASSIFICATION_EMBEDDING_DIMENSIONS;

    let response;
    try {
      response = await this.apiFetch(
        "/embeddings",
        { model: this.embeddingModel, input: text, dimensions },
        signal,
      );
    } catch (error) {
      if (error?.name === "AbortError" || signal?.aborted) {
        throw new ValidationError("RUN_CANCELLED", "Embedding cancelled.");
      }
      throw new ValidationError(errorCode, "Embedding request failed.");
    }
    if (!response.ok) {
      throw new ValidationError(
        errorCode,
        `Embedding request returned HTTP ${response.status}.`,
      );
    }
    let data;
    try {
      data = await response.json();
    } catch {
      throw new ValidationError(errorCode, "Embedding response was invalid.");
    }
    const raw = data?.data?.[0]?.embedding;
    // Matryoshka-trained embedding models may ignore `dimensions`; their
    // prefix is a valid lower-dimensional embedding once re-normalized.
    const embedding = normalizeEmbeddingVector(
      Array.isArray(raw) ? raw.slice(0, dimensions) : null,
    );
    if (!embedding || embedding.length !== dimensions) {
      throw new ValidationError(
        errorCode,
        `Embedding provider returned an invalid ${dimensions}-dimensional vector.`,
      );
    }
    return embedding;
  }
}
