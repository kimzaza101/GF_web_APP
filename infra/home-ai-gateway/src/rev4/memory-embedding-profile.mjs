export const MEMORY_EMBEDDING_PROFILE_VERSION = "eg-ollama-rqd-v2-d512";
export const MEMORY_EMBEDDING_DIMENSIONS = 512;

const MODEL_DIGEST_PATTERN = /^[a-f0-9]{64}$/iu;
const EMBEDDINGGEMMA_MODEL_PATTERN = /^embeddinggemma(?:-2)?(?::[^\s]+)?$/iu;
export const LEGACY_MEMORY_EMBEDDING_PROFILE_VERSION = "eg-ollama-rqd-v1-d768";

export function memoryEmbeddingDimensionsForModelKey(modelKey) {
  if (typeof modelKey !== "string") return null;
  if (modelKey.endsWith(`/${MEMORY_EMBEDDING_PROFILE_VERSION}`)) return 512;
  if (modelKey.endsWith(`/${LEGACY_MEMORY_EMBEDDING_PROFILE_VERSION}`)) {
    return 768;
  }
  return null;
}

export function normalizeEmbeddingVector(vector) {
  if (!Array.isArray(vector) || !vector.every(Number.isFinite)) return null;
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  if (!Number.isFinite(norm) || norm <= 0) return null;
  return vector.map((value) => value / norm);
}

export function buildMemoryEmbeddingModelKey(modelName, modelDigest) {
  if (
    typeof modelName !== "string" ||
    !modelName.trim() ||
    modelName.length > 128 ||
    /\s/u.test(modelName) ||
    !EMBEDDINGGEMMA_MODEL_PATTERN.test(modelName) ||
    !MODEL_DIGEST_PATTERN.test(modelDigest ?? "")
  ) {
    throw new TypeError(
      "A model name and exact 64-character Ollama SHA-256 digest are required.",
    );
  }
  return `${modelName}@${modelDigest.toLowerCase()}/${MEMORY_EMBEDDING_PROFILE_VERSION}`;
}

export function buildLegacyMemoryEmbeddingModelKey(modelName, modelDigest) {
  const current = buildMemoryEmbeddingModelKey(modelName, modelDigest);
  return current.replace(
    `/${MEMORY_EMBEDDING_PROFILE_VERSION}`,
    `/${LEGACY_MEMORY_EMBEDDING_PROFILE_VERSION}`,
  );
}

export function formatEmbeddingPrompt(
  text,
  purpose,
  modelName = "embeddinggemma:latest",
) {
  if (typeof text !== "string" || !text.trim()) {
    throw new TypeError("Embedding text must be a non-empty string.");
  }
  if (!EMBEDDINGGEMMA_MODEL_PATTERN.test(modelName)) {
    if (purpose === "classification") return text;
    throw new TypeError(
      "This Memory prompt profile only supports the pinned EmbeddingGemma model family.",
    );
  }
  switch (purpose) {
    case "query":
      return `task: search result | query: ${text}`;
    case "document":
      return `title: none | text: ${text}`;
    case "classification":
      return `task: classification | query: ${text}`;
    default:
      throw new TypeError(
        "Embedding purpose must be query, document, or classification.",
      );
  }
}

export function normalizeOllamaDigest(value) {
  if (typeof value !== "string" || !MODEL_DIGEST_PATTERN.test(value)) {
    return null;
  }
  return value.toLowerCase();
}
