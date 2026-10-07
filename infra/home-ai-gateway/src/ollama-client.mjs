export class OllamaClient {
  constructor(config) {
    this.baseUrl = config.ollamaBaseUrl.replace(/\/+$/, "");
    this.defaultModel = config.defaultModel;
    this.allowedModels = new Set(config.allowedModels);
    this.numGpu = config.numGpu;
    this.timeoutMs = config.timeoutMs;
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
    temperature,
    signal,
  }) {
    const targetModel = model || this.defaultModel;

    if (!this.allowedModels.has(targetModel)) {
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
      },
    };

    if (temperature !== undefined && temperature !== null) {
      payload.options.temperature = Number(temperature);
    }

    if (Array.isArray(tools) && tools.length > 0) {
      payload.tools = tools;
    }

    if (responseSchema) {
      payload.format = responseSchema;
    }

    // Merge caller signal with timeout signal
    const timeoutSignal = AbortSignal.timeout(this.timeoutMs);
    const combinedSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;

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
        const timeoutErr = new Error(`Inference request timed out after ${this.timeoutMs}ms.`);
        timeoutErr.status = 504;
        timeoutErr.code = "GATEWAY_TIMEOUT";
        throw timeoutErr;
      }
      const netErr = new Error(`Failed to communicate with Ollama: ${err.message}`);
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
    if (!message.tool_calls && Array.isArray(tools) && tools.length > 0 && typeof message.content === "string") {
      try {
        const trimmed = message.content.trim();
        if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
          const parsed = JSON.parse(trimmed);
          if (parsed.name && (parsed.arguments || parsed.parameters)) {
            message.tool_calls = [
              {
                id: `call_${crypto.randomUUID()}`,
                type: "function",
                function: {
                  name: parsed.name,
                  arguments: typeof parsed.arguments === "object" ? JSON.stringify(parsed.arguments) : (parsed.arguments || JSON.stringify(parsed.parameters || {})),
                },
              },
            ];
          }
        }
      } catch {
        // Not a JSON tool call string, leave as plain content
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
