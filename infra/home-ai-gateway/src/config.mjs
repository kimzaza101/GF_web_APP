import {
  buildMemoryEmbeddingModelKey,
  buildLegacyMemoryEmbeddingModelKey,
  buildRemoteMemoryEmbeddingModelKey,
  normalizeOllamaDigest,
} from "./rev4/memory-embedding-profile.mjs";

export function loadConfig(env = process.env) {
  const port = parseInt(env.PORT || env.GATEWAY_PORT || "3002", 10);
  const host = env.HOST || "127.0.0.1";
  const gatewayToken = env.GATEWAY_TOKEN || "";
  const systemBaseUrl = env.SYSTEM_BASE_URL || "http://127.0.0.1:3000";
  const systemServiceToken =
    env.SYSTEM_INTERNAL_TOKEN || env.SYSTEM_SERVICE_TOKEN || "";
  const ollamaBaseUrl = env.OLLAMA_BASE_URL || "http://127.0.0.1:11434";
  const aiProvider = (env.AI_PROVIDER || "ollama").trim().toLowerCase();
  if (!["ollama", "openai_compat"].includes(aiProvider)) {
    throw new Error("AI_PROVIDER must be ollama or openai_compat.");
  }
  const remoteAi = aiProvider === "openai_compat";
  const aiApiBaseUrl = remoteAi ? env.AI_API_BASE_URL?.trim() || "" : "";
  const aiApiKey = remoteAi ? env.AI_API_KEY?.trim() || "" : "";
  const aiReasoningEffort = env.AI_REASONING_EFFORT?.trim() || "";
  const aiDisableThinking = env.AI_DISABLE_THINKING?.trim() === "true";
  if (remoteAi) {
    if (!aiApiBaseUrl || !aiApiKey) {
      throw new Error(
        "AI_PROVIDER=openai_compat requires AI_API_BASE_URL and AI_API_KEY.",
      );
    }
    const apiUrl = new URL(aiApiBaseUrl);
    if (apiUrl.protocol !== "https:" || apiUrl.username || apiUrl.password) {
      throw new Error(
        "AI_API_BASE_URL must be an https URL without credentials.",
      );
    }
    for (const name of [
      "AI_PERSONA_MODEL",
      "AI_ROUTER_MODEL",
      "AI_PLANNER_MODEL",
    ]) {
      if (!env[name]?.trim()) {
        throw new Error(`AI_PROVIDER=openai_compat requires ${name}.`);
      }
    }
  }
  const remoteModel = (name) => env[name]?.trim();
  const defaultModel = remoteAi
    ? remoteModel("AI_PERSONA_MODEL")
    : env.OLLAMA_MODEL || "scb10x/llama3.1-typhoon2-8b-instruct";
  const personaModel = remoteAi
    ? remoteModel("AI_PERSONA_MODEL")
    : env.OLLAMA_PERSONA_MODEL || "scb10x/llama3.1-typhoon2-8b-instruct";
  const routerModel = remoteAi
    ? remoteModel("AI_ROUTER_MODEL")
    : env.OLLAMA_ROUTER_MODEL || "qwen3:1.7b";
  const plannerModel = remoteAi
    ? remoteModel("AI_PLANNER_MODEL")
    : env.OLLAMA_PLANNER_MODEL || "qwen3.5:4b";
  // Leave placement to Ollama by default so compatible GPU backends are used.
  // Set OLLAMA_NUM_GPU=0 only when CPU-only inference is intentional.
  const numGpu =
    env.OLLAMA_NUM_GPU !== undefined && String(env.OLLAMA_NUM_GPU).trim() !== ""
      ? parseInt(env.OLLAMA_NUM_GPU, 10)
      : undefined;
  const timeoutMs = parseInt(env.REQUEST_TIMEOUT_MS || "300000", 10);
  const maxBodyBytes = parseInt(env.MAX_BODY_BYTES || "262144", 10);
  const maxConcurrentRequests = parseInt(
    env.MAX_CONCURRENT_REQUESTS || "1",
    10,
  );

  // Keep the Gateway context app-scoped. A machine-wide OLLAMA_NUM_CTX may
  // be intended for other Ollama clients and must not silently raise this
  // process above the qualified default. Use AI_CORE_CONTEXT_LIMIT to opt in.
  const numCtx = parseInt(env.AI_CORE_CONTEXT_LIMIT || "8192", 10);
  const numPredict = parseInt(
    env.OLLAMA_NUM_PREDICT || env.MAX_TOKENS || "1024",
    10,
  );

  const deepModel = remoteAi
    ? remoteModel("AI_DEEP_MODEL") || plannerModel
    : env.OLLAMA_DEEP_MODEL || "qwen3.5:9b";
  const embeddingModel = remoteAi
    ? remoteModel("AI_EMBEDDING_MODEL") || ""
    : env.EMBEDDING_MODEL || "embeddinggemma:latest";
  const embeddingModelDigest = normalizeOllamaDigest(
    env.EMBEDDING_MODEL_DIGEST?.trim(),
  );
  const vectorMemoryEnabled = env.AI_VECTOR_MEMORY_ENABLED === "true";
  const automaticMemoryEnabled = env.AI_AUTOMATIC_MEMORY_ENABLED === "true";
  if (automaticMemoryEnabled && !vectorMemoryEnabled) {
    throw new Error(
      "AI_AUTOMATIC_MEMORY_ENABLED requires AI_VECTOR_MEMORY_ENABLED so accepted facts have searchable vectors.",
    );
  }
  const memoryMinSimilarity =
    env.AI_MEMORY_MIN_SIMILARITY === undefined ||
    String(env.AI_MEMORY_MIN_SIMILARITY).trim() === ""
      ? undefined
      : Number(env.AI_MEMORY_MIN_SIMILARITY);
  const memoryEmbeddingModelKey =
    env.AI_MEMORY_EMBEDDING_MODEL_KEY?.trim() || "";
  const audioEnabled = env.LOCAL_AUDIO_ENABLED?.trim().toLowerCase() === "true";
  const ttsBaseUrl = env.LOCAL_TTS_BASE_URL || "http://127.0.0.1:8090";
  const ttsAuthToken = env.LOCAL_TTS_AUTH_TOKEN?.trim() || "";
  if (audioEnabled && !ttsAuthToken) {
    throw new Error(
      "LOCAL_AUDIO_ENABLED requires LOCAL_TTS_AUTH_TOKEN in the Gateway environment.",
    );
  }
  if (vectorMemoryEnabled && remoteAi) {
    if (
      !Number.isFinite(memoryMinSimilarity) ||
      memoryMinSimilarity < -1 ||
      memoryMinSimilarity > 1
    ) {
      throw new Error(
        "AI_VECTOR_MEMORY_ENABLED requires calibrated AI_MEMORY_MIN_SIMILARITY between -1 and 1.",
      );
    }
    let expectedRemoteKey = "";
    try {
      expectedRemoteKey = buildRemoteMemoryEmbeddingModelKey(embeddingModel);
    } catch {
      // Reported below.
    }
    if (!expectedRemoteKey || memoryEmbeddingModelKey !== expectedRemoteKey) {
      throw new Error(
        "AI_MEMORY_EMBEDDING_MODEL_KEY must equal <AI_EMBEDDING_MODEL>/oai-compat-v1-d768.",
      );
    }
  } else if (vectorMemoryEnabled) {
    let expectedMemoryEmbeddingModelKey = "";
    if (embeddingModelDigest) {
      expectedMemoryEmbeddingModelKey = buildMemoryEmbeddingModelKey(
        embeddingModel,
        embeddingModelDigest,
      );
    }
    if (
      !Number.isFinite(memoryMinSimilarity) ||
      memoryMinSimilarity < -1 ||
      memoryMinSimilarity > 1
    ) {
      throw new Error(
        "AI_VECTOR_MEMORY_ENABLED requires calibrated AI_MEMORY_MIN_SIMILARITY between -1 and 1.",
      );
    }
    if (!embeddingModelDigest || !memoryEmbeddingModelKey) {
      throw new Error(
        "AI_VECTOR_MEMORY_ENABLED requires EMBEDDING_MODEL_DIGEST and its derived profile key.",
      );
    }
    const expectedLegacyEmbeddingModelKey = embeddingModelDigest
      ? buildLegacyMemoryEmbeddingModelKey(embeddingModel, embeddingModelDigest)
      : "";
    if (
      memoryEmbeddingModelKey !== expectedMemoryEmbeddingModelKey &&
      memoryEmbeddingModelKey !== expectedLegacyEmbeddingModelKey
    ) {
      throw new Error(
        `AI_MEMORY_EMBEDDING_MODEL_KEY must match the model digest and a supported 512D or legacy 768D profile.`,
      );
    }
    const ollamaUrl = new URL(ollamaBaseUrl);
    if (
      ollamaUrl.protocol !== "http:" ||
      !["localhost", "127.0.0.1", "[::1]"].includes(ollamaUrl.hostname) ||
      ollamaUrl.username ||
      ollamaUrl.password
    ) {
      throw new Error(
        "Vector Memory requires Ollama on loopback so private text stays on this PC.",
      );
    }
  }

  const fallbackModels = (
    env.OLLAMA_FALLBACK_MODELS ||
    "qwen3.5:9b,qwen3:4b,qwen2.5-coder:7b,qwen2.5-coder:1.5b,nomic-embed-text"
  )
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);

  const rawAllowed = [
    defaultModel,
    personaModel,
    routerModel,
    plannerModel,
    deepModel,
    embeddingModel,
    ...fallbackModels,
  ];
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
    systemBaseUrl,
    systemServiceToken,
    ollamaBaseUrl,
    aiProvider,
    aiApiBaseUrl,
    aiApiKey,
    aiReasoningEffort,
    aiDisableThinking,
    defaultModel,
    personaModel,
    routerModel,
    plannerModel,
    deepModel,
    embeddingModel,
    embeddingModelDigest,
    vectorMemoryEnabled,
    automaticMemoryEnabled,
    memoryMinSimilarity,
    memoryEmbeddingModelKey,
    audioEnabled,
    ttsBaseUrl,
    ttsAuthToken,
    allowedModels,
    numGpu,
    numCtx,
    numPredict,
    timeoutMs,
    maxBodyBytes,
    maxConcurrentRequests,
  };
}
