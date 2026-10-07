/**
 * Embedding Client (Section 5.1 of ai_assistant_architecture_v1.md)
 * Produces vector embeddings for Long-Term Memory and Semantic Retrieval using nomic-embed-text
 */

export class EmbeddingClient {
  constructor(config) {
    this.baseUrl = config.ollamaBaseUrl.replace(/\/+$/, "");
    this.embeddingModel = config.embeddingModel || "nomic-embed-text";
    this.numGpu = config.numGpu;
  }

  async embed(text, modelOverride = null) {
    const targetModel = modelOverride || this.embeddingModel;
    if (!text || typeof text !== "string" || !text.trim()) {
      throw new Error("Input text for embedding must be a non-empty string.");
    }

    const res = await fetch(`${this.baseUrl}/api/embeddings`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: targetModel,
        prompt: text.trim(),
        options: {
          num_gpu: this.numGpu,
        },
      }),
    });

    if (!res.ok) {
      const errBody = await res.text();
      const error = new Error(`Ollama embedding error (${res.status}): ${errBody}`);
      error.status = 502;
      throw error;
    }

    const data = await res.json();
    if (!Array.isArray(data.embedding) || data.embedding.length === 0) {
      throw new Error("Ollama returned an empty embedding vector.");
    }

    return {
      model: targetModel,
      embedding: data.embedding,
      dimensions: data.embedding.length,
    };
  }

  async embedBatch(texts, modelOverride = null) {
    if (!Array.isArray(texts)) {
      throw new Error("Input texts must be an array of strings.");
    }

    const results = [];
    for (const text of texts) {
      const item = await this.embed(text, modelOverride);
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
