export function loadConfig(env = process.env) {
  const port = parseInt(env.PORT || env.GATEWAY_PORT || "3002", 10);
  const host = env.HOST || "127.0.0.1";
  const gatewayToken = env.GATEWAY_TOKEN || "";
  const ollamaBaseUrl = env.OLLAMA_BASE_URL || "http://127.0.0.1:11434";
  const defaultModel = env.OLLAMA_MODEL || "qwen2.5-coder:7b";
  const numGpu = env.OLLAMA_NUM_GPU !== undefined ? parseInt(env.OLLAMA_NUM_GPU, 10) : 0;
  const timeoutMs = parseInt(env.REQUEST_TIMEOUT_MS || "90000", 10);
  const maxBodyBytes = parseInt(env.MAX_BODY_BYTES || "262144", 10);
  const maxConcurrentRequests = parseInt(env.MAX_CONCURRENT_REQUESTS || "1", 10);

  const deepModel = env.OLLAMA_DEEP_MODEL || "qwen3.5:9b";
  const embeddingModel = env.EMBEDDING_MODEL || "nomic-embed-text";

  const fallbackModels = (env.OLLAMA_FALLBACK_MODELS || "qwen3.5:9b,qwen3:4b,qwen2.5-coder:1.5b")
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);

  const allowedModels = Array.from(new Set([defaultModel, deepModel, embeddingModel, ...fallbackModels]));

  return {
    port,
    host,
    gatewayToken,
    ollamaBaseUrl,
    defaultModel,
    deepModel,
    embeddingModel,
    allowedModels,
    numGpu,
    timeoutMs,
    maxBodyBytes,
    maxConcurrentRequests,
  };
}
