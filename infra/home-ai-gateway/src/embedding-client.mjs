/**
 * Embedding Client (Section 5.1 of ai_assistant_architecture_v1.md)
 * Produces vector embeddings for Long-Term Memory and Semantic Retrieval using nomic-embed-text
 */

export class EmbeddingClient {
  constructor(config) {
    this.baseUrl = config.ollamaBaseUrl.replace(/\/+$/, "");
    this.embeddingModel = config.embeddingModel || "nomic-embed-text";
    this.numGpu = config.numGpu;
    this.timeoutMs = config.timeoutMs || 30000;
  }

  async embed(text, modelOverride = null, signal = null) {
    const targetModel = modelOverride || this.embeddingModel;
    if (!text || typeof text !== "string" || !text.trim()) {
      const err = new Error(
        "Input text for embedding must be a non-empty string.",
      );
      err.status = 400;
      err.code = "BAD_REQUEST";
      throw err;
    }

    const timeoutSignal = AbortSignal.timeout(this.timeoutMs);
    const combinedSignal = signal
      ? AbortSignal.any([signal, timeoutSignal])
      : timeoutSignal;

    let res;
    try {
      res = await fetch(`${this.baseUrl}/api/embeddings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: targetModel,
          prompt: text.trim(),
          options: {
            num_gpu: this.numGpu,
          },
        }),
        signal: combinedSignal,
      });
    } catch (err) {
      if (err.name === "TimeoutError" || timeoutSignal.aborted) {
        const timeoutErr = new Error(
          `Embedding request timed out after ${this.timeoutMs}ms.`,
        );
        timeoutErr.status = 504;
        timeoutErr.code = "GATEWAY_TIMEOUT";
        throw timeoutErr;
      }
      if (err.name === "AbortError" || signal?.aborted) {
        const cancelErr = new Error(
          "Embedding request was aborted by client disconnect.",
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
      const errBody = await res.text();
      const error = new Error(
        `Ollama embedding error (${res.status}): ${errBody}`,
      );
      error.status = res.status >= 500 ? 502 : res.status;
      error.code = "UPSTREAM_ERROR";
      throw error;
    }

    const data = await res.json();
    if (!Array.isArray(data.embedding) || data.embedding.length === 0) {
      const err = new Error("Ollama returned an empty embedding vector.");
      err.status = 502;
      err.code = "UPSTREAM_ERROR";
      throw err;
    }

    return {
      model: targetModel,
      embedding: data.embedding,
      dimensions: data.embedding.length,
    };
  }

  async embedBatch(texts, modelOverride = null, signal = null) {
    if (!Array.isArray(texts)) {
      const err = new Error("Input texts must be an array of strings.");
      err.status = 400;
      err.code = "BAD_REQUEST";
      throw err;
    }

    const results = [];
    for (const text of texts) {
      const item = await this.embed(text, modelOverride, signal);
      results.push(item);
    }

    return {
      model: modelOverride || this.embeddingModel,
      count: results.length,
      embeddings: results.map((r) => r.embedding),
      dimensions: results[0]?.dimensions || 768,
    };
  }
}
