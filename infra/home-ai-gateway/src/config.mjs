export function loadConfig(env = process.env) {
  const port = parseInt(env.PORT || env.GATEWAY_PORT || "3002", 10);
  const host = env.HOST || "127.0.0.1";
  const gatewayToken = env.GATEWAY_TOKEN || "";
  const ollamaBaseUrl = env.OLLAMA_BASE_URL || "http://127.0.0.1:11434";
  const defaultModel = env.OLLAMA_MODEL || "scb10x/llama3.1-typhoon2-8b-instruct";
  const personaModel = env.OLLAMA_PERSONA_MODEL || "scb10x/llama3.1-typhoon2-8b-instruct";
  const plannerModel = env.OLLAMA_PLANNER_MODEL || "qwen3.5:4b";
  // Leave placement to Ollama by default so compatible GPU backends are used.
  // Set OLLAMA_NUM_GPU=0 only when CPU-only inference is intentional.
  const numGpu = env.OLLAMA_NUM_GPU !== undefined && String(env.OLLAMA_NUM_GPU).trim() !== ""
    ? parseInt(env.OLLAMA_NUM_GPU, 10)
    : undefined;
  const timeoutMs = parseInt(env.REQUEST_TIMEOUT_MS || "300000", 10);
  const maxBodyBytes = parseInt(env.MAX_BODY_BYTES || "262144", 10);
  const maxConcurrentRequests = parseInt(env.MAX_CONCURRENT_REQUESTS || "1", 10);

  const numCtx = parseInt(env.OLLAMA_NUM_CTX || env.CONTEXT_LIMIT || "8192", 10);
  const numPredict = parseInt(env.OLLAMA_NUM_PREDICT || env.MAX_TOKENS || "1024", 10);

  const deepModel = env.OLLAMA_DEEP_MODEL || "qwen3.5:9b";
  const embeddingModel = env.EMBEDDING_MODEL || "embeddinggemma:latest";

  const fallbackModels = (env.OLLAMA_FALLBACK_MODELS || "qwen3.5:9b,qwen3:4b,qwen2.5-coder:7b,qwen2.5-coder:1.5b,nomic-embed-text")
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);

  const rawAllowed = [defaultModel, personaModel, plannerModel, deepModel, embeddingModel, ...fallbackModels];
  const allowedSet = new Set();
  for (const model of rawAllowed) {
    if (!model) continue;
    allowedSet.add(model);
    if (!model.includes(":")) {
      allowedSet.add(`${model}:latest`);
    } else if (model.endsWith(":latest")) {
      allowedSet.add(model.replace(/:latest$/, ""));
    }
  }
  const allowedModels = Array.from(allowedSet);

  return {
    port,
    host,
    gatewayToken,
    ollamaBaseUrl,
    defaultModel,
    personaModel,
    plannerModel,
    deepModel,
    embeddingModel,
    allowedModels,
    numGpu,
    numCtx,
    numPredict,
    timeoutMs,
    maxBodyBytes,
    maxConcurrentRequests,
  };
}
