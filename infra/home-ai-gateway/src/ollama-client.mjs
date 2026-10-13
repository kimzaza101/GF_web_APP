import crypto from "node:crypto";

export class OllamaClient {
  constructor(config) {
    this.baseUrl = config.ollamaBaseUrl.replace(/\/+$/, "");
    this.defaultModel = config.defaultModel;
    this.allowedModels = new Set(config.allowedModels);
    this.numGpu = config.numGpu;
    this.numCtx = config.numCtx || 8192;
    this.numPredict = config.numPredict || 1024;
    this.timeoutMs = config.timeoutMs;
  }

  isModelAllowed(modelName) {
    if (!modelName) return false;
    if (this.allowedModels.has(modelName)) return true;
    if (
      !modelName.includes(":") &&
      this.allowedModels.has(`${modelName}:latest`)
    )
      return true;
    if (
      modelName.endsWith(":latest") &&
      this.allowedModels.has(modelName.replace(/:latest$/, ""))
    )
      return true;
    return false;
  }

  async checkConnectivity(timeoutMs = 1000) {
    try {
      const response = await fetch(`${this.baseUrl}/api/version`, {
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        return {
          ok: false,
          status: "unreachable",
          baseUrl: this.baseUrl,
          error: `Ollama returned HTTP ${response.status}`,
        };
      }
      const payload = await response.json();
      return {
        ok: true,
        status: "connected",
        baseUrl: this.baseUrl,
        version: payload.version || "unknown",
      };
    } catch (error) {
      return {
        ok: false,
        status: "unreachable",
        baseUrl: this.baseUrl,
        error: error.message,
      };
    }
  }

  async checkHealth(timeoutMs = 4000) {
    try {
      const versionSignal = AbortSignal.timeout(timeoutMs);
      const versionRes = await fetch(`${this.baseUrl}/api/version`, {
        signal: versionSignal,
      });
      if (!versionRes.ok) {
        return {
          ok: false,
          status: "unreachable",
          error: `Ollama returned HTTP ${versionRes.status}`,
        };
      }
      const versionData = await versionRes.json();

      const tagsSignal = AbortSignal.timeout(timeoutMs);
      const tagsRes = await fetch(`${this.baseUrl}/api/tags`, {
        signal: tagsSignal,
      });
      const tagsData = tagsRes.ok ? await tagsRes.json() : { models: [] };

      const installedModels = (tagsData.models || []).map((m) => m.name);
      const defaultModelAvailable = installedModels.some(
        (m) => m === this.defaultModel || m.startsWith(`${this.defaultModel}:`),
      );

      return {
        ok: true,
        status: "connected",
        baseUrl: this.baseUrl,
        version: versionData.version || "unknown",
        installedModels,
        defaultModel: this.defaultModel,
        defaultModelAvailable,
      };
    } catch (err) {
      return {
        ok: false,
        status: "unreachable",
        baseUrl: this.baseUrl,
        error: err.message,
      };
    }
  }

  async chat({
    model,
    messages,
    tools,
    responseSchema,
    think,
    temperature,
    numCtx,
    numPredict,
    signal,
  }) {
    const targetModel = model || this.defaultModel;

    if (!this.isModelAllowed(targetModel)) {
      const error = new Error(
        `Model '${targetModel}' is not in the allowed models whitelist: [${Array.from(this.allowedModels).join(", ")}]`,
      );
      error.status = 400;
      error.code = "MODEL_NOT_ALLOWED";
      throw error;
    }

    const payload = {
      model: targetModel,
      messages,
      stream: false,
      options: {
        num_gpu: this.numGpu,
        num_ctx: numCtx !== undefined ? Number(numCtx) : this.numCtx,
      },
    };

    if (numPredict !== undefined && numPredict !== null) {
      payload.options.num_predict = Number(numPredict);
    } else if (this.numPredict) {
      payload.options.num_predict = this.numPredict;
    }

    if (temperature !== undefined && temperature !== null) {
      payload.options.temperature = Number(temperature);
    }

    if (Array.isArray(tools) && tools.length > 0) {
      payload.tools = tools;
    }

    if (responseSchema) {
      payload.format = responseSchema;
    }

    if (think !== undefined) {
      payload.think = think;
    }

    // Merge caller signal with timeout signal
    const timeoutSignal = AbortSignal.timeout(this.timeoutMs);
    const combinedSignal = signal
      ? AbortSignal.any([signal, timeoutSignal])
      : timeoutSignal;

    let res;
    try {
      res = await fetch(`${this.baseUrl}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: combinedSignal,
      });
    } catch (err) {
      if (err.name === "TimeoutError" || timeoutSignal.aborted) {
        const timeoutErr = new Error(
          `Inference request timed out after ${this.timeoutMs}ms.`,
        );
        timeoutErr.status = 504;
        timeoutErr.code = "GATEWAY_TIMEOUT";
        throw timeoutErr;
      }
      if (err.name === "AbortError" || signal?.aborted) {
        const cancelErr = new Error(
          "Inference request was aborted by client disconnect.",
        );
        cancelErr.status = 499;
        cancelErr.code = "CLIENT_CLOSED_REQUEST";
        throw cancelErr;
      }
      const netErr = new Error(
        `Failed to communicate with Ollama: ${err.message}`,
      );
      netErr.status = 503;
      netErr.code = "OLLAMA_UNAVAILABLE";
      throw netErr;
    }

    if (!res.ok) {
      const errorBody = await res.text();
      const err = new Error(`Ollama API error (${res.status}): ${errorBody}`);
      err.status = res.status >= 500 ? 502 : res.status;
      err.code = "UPSTREAM_ERROR";
      throw err;
    }

    const data = await res.json();
    if (data.error) {
      const err = new Error(data.error);
      err.status = 502;
      err.code = "UPSTREAM_ERROR";
      throw err;
    }

    // Normalize tool calls if model returned JSON string in content matching tool call format
    const message = data.message || { role: "assistant", content: "" };
    if (
      !message.tool_calls &&
      Array.isArray(tools) &&
      tools.length > 0 &&
      typeof message.content === "string"
    ) {
      try {
        const trimmed = message.content.trim();
        if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
          const parsed = JSON.parse(trimmed);
          if (parsed.name && (parsed.arguments || parsed.parameters)) {
            const rawArgs = parsed.arguments ?? parsed.parameters ?? {};
            let argsObj = rawArgs;
            if (typeof rawArgs === "string") {
              try {
                argsObj = JSON.parse(rawArgs);
              } catch {
                argsObj = {};
              }
            }
            message.tool_calls = [
              {
                id: `call_${crypto.randomUUID()}`,
                type: "function",
                function: {
                  name: parsed.name,
                  arguments: argsObj,
                },
              },
            ];
          }
        }
      } catch {
        // Not a JSON tool call string, leave as plain content
      }
    }

    // Ensure all tool call arguments are normalized objects when valid JSON
    if (Array.isArray(message.tool_calls)) {
      for (const call of message.tool_calls) {
        if (call?.function && typeof call.function.arguments === "string") {
          try {
            call.function.arguments = JSON.parse(call.function.arguments);
          } catch {
            // Keep original if not JSON
          }
        }
      }
    }

    return {
      model: data.model || targetModel,
      created_at: data.created_at || new Date().toISOString(),
      message,
      done: data.done ?? true,
      done_reason: data.done_reason ?? "stop",
      total_duration: data.total_duration ?? 0,
      load_duration: data.load_duration ?? 0,
      prompt_eval_count: data.prompt_eval_count ?? 0,
      eval_count: data.eval_count ?? 0,
    };
  }
}
