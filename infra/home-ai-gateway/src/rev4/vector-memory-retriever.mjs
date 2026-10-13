/**
 * Vector Memory Retriever
 *
 * AI Core embeds the query and ranks a bounded System-owned candidate set.
 * This component never reads a database and returns only active, valid,
 * current-owner memories. A signed `memory.search` grant is required.
 */

import { ValidationError } from "./contracts.mjs";
import { MEMORY_EMBEDDING_DIMENSIONS } from "./memory-embedding-profile.mjs";

function hasMemorySearchCapability(grant) {
  return (
    Array.isArray(grant?.tools) &&
    grant.tools.includes("memory.search") &&
    Array.isArray(grant?.serviceScopes) &&
    grant.serviceScopes.includes("memory.search")
  );
}

function isFiniteVector(vector, dimensions) {
  return (
    Array.isArray(vector) &&
    vector.length === dimensions &&
    vector.every((value) => typeof value === "number" && Number.isFinite(value))
  );
}

export function cosineSimilarity(left, right) {
  if (!left?.length || left.length !== right?.length) return 0;

  let dot = 0;
  let normLeft = 0;
  let normRight = 0;
  for (let index = 0; index < left.length; index += 1) {
    dot += left[index] * right[index];
    normLeft += left[index] ** 2;
    normRight += right[index] ** 2;
  }

  const denominator = Math.sqrt(normLeft) * Math.sqrt(normRight);
  return denominator > 0 ? dot / denominator : 0;
}

function isCurrentActiveMemory(candidate, ownerId, referenceNow) {
  if (
    !candidate ||
    candidate.owner_id !== ownerId ||
    candidate.status !== "active"
  ) {
    return false;
  }

  const now = Date.parse(referenceNow);
  const validFrom = Date.parse(candidate.valid_from);
  const validUntil = candidate.valid_until
    ? Date.parse(candidate.valid_until)
    : null;
  const expiresAt = candidate.expires_at
    ? Date.parse(candidate.expires_at)
    : null;

  return (
    Number.isFinite(now) &&
    Number.isFinite(validFrom) &&
    validFrom <= now &&
    (validUntil === null ||
      (Number.isFinite(validUntil) && validUntil > now)) &&
    (expiresAt === null || (Number.isFinite(expiresAt) && expiresAt > now))
  );
}

export class VectorMemoryRetriever {
  constructor({ modelProvider, candidateStore, options = {} } = {}) {
    this.modelProvider = modelProvider;
    this.candidateStore = candidateStore;
    this.dimensions = options.dimensions ?? MEMORY_EMBEDDING_DIMENSIONS;
    this.topK = options.topK ?? 5;
    this.minSimilarity = options.minSimilarity;
    this.embeddingModelKey = options.embeddingModelKey;

    if (!modelProvider || typeof modelProvider.embed !== "function") {
      throw new TypeError(
        "VectorMemoryRetriever requires modelProvider.embed.",
      );
    }
    if (!candidateStore || typeof candidateStore.searchVector !== "function") {
      throw new TypeError(
        "VectorMemoryRetriever requires a System candidateStore.searchVector adapter.",
      );
    }
    if (!Number.isSafeInteger(this.dimensions) || this.dimensions < 1) {
      throw new TypeError("Vector dimensions must be a positive safe integer.");
    }
    if (!Number.isSafeInteger(this.topK) || this.topK < 1 || this.topK > 20) {
      throw new TypeError("Vector topK must be an integer between 1 and 20.");
    }
    if (
      !Number.isFinite(this.minSimilarity) ||
      this.minSimilarity < -1 ||
      this.minSimilarity > 1
    ) {
      throw new TypeError(
        "A calibrated minSimilarity between -1 and 1 is required.",
      );
    }
    if (
      typeof this.embeddingModelKey !== "string" ||
      !this.embeddingModelKey.trim()
    ) {
      throw new TypeError("A pinned embeddingModelKey is required.");
    }
  }

  async retrieve({ query, grant, referenceNow, signal = null } = {}) {
    if (!hasMemorySearchCapability(grant)) return [];
    if (signal?.aborted) {
      throw new ValidationError("RUN_CANCELLED", "Memory retrieval cancelled.");
    }
    if (typeof query !== "string" || !query.trim()) return [];

    const queryVector = await this.modelProvider.embed(
      { text: query, purpose: "query" },
      { signal },
    );
    if (!isFiniteVector(queryVector, this.dimensions)) {
      throw new ValidationError(
        "MODEL_UNAVAILABLE",
        `Memory query embedding must contain ${this.dimensions} finite values.`,
      );
    }

    const candidateLimit = Math.min(this.topK * 4, 100);
    const candidates = await this.candidateStore.searchVector({
      queryVector,
      limit: candidateLimit,
      grant,
      referenceNow,
      signal,
    });
    if (!Array.isArray(candidates) || candidates.length > candidateLimit) {
      throw new ValidationError(
        "CONTRACT_MISMATCH",
        "System vector-memory search must return a bounded candidate array.",
      );
    }
    if (signal?.aborted) {
      throw new ValidationError("RUN_CANCELLED", "Memory retrieval cancelled.");
    }

    return candidates
      .filter(
        (candidate) =>
          isCurrentActiveMemory(candidate, grant.ownerId, referenceNow) &&
          candidate.embedding_model === this.embeddingModelKey &&
          Object.hasOwn(candidate, "valid_from") &&
          Object.hasOwn(candidate, "valid_until") &&
          Object.hasOwn(candidate, "expires_at") &&
          isFiniteVector(candidate.embedding, this.dimensions) &&
          typeof (candidate.value ?? candidate.text) === "string" &&
          (candidate.value ?? candidate.text).trim().length > 0 &&
          Buffer.byteLength(candidate.value ?? candidate.text, "utf8") <= 2048,
      )
      .map((candidate) => ({
        id: candidate.id,
        text: candidate.value ?? candidate.text,
        similarity: cosineSimilarity(queryVector, candidate.embedding),
        validFrom: candidate.valid_from,
        validUntil: candidate.valid_until,
        expiresAt: candidate.expires_at,
      }))
      .filter((candidate) => candidate.similarity >= this.minSimilarity)
      .sort((left, right) => right.similarity - left.similarity)
      .slice(0, this.topK);
  }
}
