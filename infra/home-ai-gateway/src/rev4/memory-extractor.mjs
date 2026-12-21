/**
 * Memory candidate extraction and vectorization. The System owns both review
 * staging and automatic STORE / UPDATE / IGNORE policy decisions.
 */

import crypto from "node:crypto";
import {
  extractAutomaticMemoryCandidate,
  canExtractAutomaticProjectMemory,
  validateAutomaticMemoryCandidate,
} from "@secretary/contracts";
import { ValidationError } from "./contracts.mjs";
import {
  MEMORY_EMBEDDING_DIMENSIONS,
  memoryEmbeddingDimensionsForModelKey,
} from "./memory-embedding-profile.mjs";

const REMEMBER_INTENT =
  /^\s*(?:ช่วย\s*)?(?:จำว่า|จำไว้ว่า|อย่าลืมว่า|remember(?:\s+that)?|please\s+remember(?:\s+that)?)\s*(.+)$/iu;

export class MemoryExtractor {
  constructor(systemPort, modelProvider, options = {}) {
    this.systemPort = systemPort;
    this.modelProvider = modelProvider;
    this.embeddingModelKey = options.embeddingModelKey || "";
    this.embeddingDimensions =
      options.dimensions ??
      memoryEmbeddingDimensionsForModelKey(this.embeddingModelKey) ??
      MEMORY_EMBEDDING_DIMENSIONS;
    this.automaticStoreEnabled = options.automaticStoreEnabled !== false;
  }

  extractCandidate({ coreInput, grant }) {
    if (
      !grant?.tools?.includes("memory.stage") ||
      !grant?.serviceScopes?.includes("memory.stage")
    ) {
      return null;
    }
    const match = REMEMBER_INTENT.exec(coreInput.input.text);
    const value = match?.[1]?.trim();
    if (!value) return null;

    return {
      kind: "preference",
      key: null,
      value: value.slice(0, 2048),
      source_conversation_id: coreInput.conversationId,
      source_message_id: coreInput.messageId,
      source_run_id: coreInput.runId,
      valid_from: coreInput.referenceNow,
    };
  }

  async extractAutomaticCandidate({
    coreInput,
    grant,
    responseText = "",
    signal = null,
  }) {
    if (
      !this.automaticStoreEnabled ||
      !grant?.tools?.includes("memory.auto-store") ||
      !grant?.serviceScopes?.includes("memory.auto-store")
    ) {
      return null;
    }
    const direct = extractAutomaticMemoryCandidate({
      text: coreInput.input.text,
      conversationId: coreInput.conversationId,
      messageId: coreInput.messageId,
      runId: coreInput.runId,
      referenceNow: coreInput.referenceNow,
    });
    if (direct) return direct;
    // The model can propose only a project quote. Skip inference when the
    // source cannot meet the very same ownership rule used by System policy.
    if (!canExtractAutomaticProjectMemory(coreInput.input.text)) return null;
    if (typeof this.modelProvider.extractMemoryCandidate !== "function") {
      return null;
    }

    const proposed = await this.modelProvider.extractMemoryCandidate({
      transcript: [
        { role: "user", text: coreInput.input.text },
        { role: "assistant", text: responseText.slice(0, 8192) },
      ],
      signal,
    });
    if (
      !proposed ||
      typeof proposed !== "object" ||
      Array.isArray(proposed) ||
      proposed.kind !== "project" ||
      !(proposed.key === null || typeof proposed.key === "string") ||
      typeof proposed.value !== "string" ||
      typeof proposed.evidence !== "string"
    ) {
      return null;
    }

    const candidate = {
      kind: proposed.kind,
      key: proposed.key,
      value: proposed.value.trim(),
      evidence: proposed.evidence.trim(),
      confidence: 0.99,
      source_conversation_id: coreInput.conversationId,
      source_message_id: coreInput.messageId,
      source_run_id: coreInput.runId,
      valid_from: coreInput.referenceNow,
    };
    if (
      !candidate.value ||
      candidate.value !== candidate.evidence ||
      candidate.value.length > 200 ||
      !coreInput.input.text.includes(candidate.evidence) ||
      validateAutomaticMemoryCandidate(candidate, coreInput.input.text) !==
        "accepted"
    ) {
      return null;
    }
    return candidate;
  }

  async stageCandidate({ candidate, grant, signal = null }) {
    if (!this.embeddingModelKey) {
      throw new ValidationError(
        "MEMORY_UNAVAILABLE",
        "Vector Memory embedding model key is not configured.",
      );
    }
    const embedding = await this.modelProvider.embed(
      { text: candidate.value, purpose: "document" },
      { signal },
    );
    if (
      !Array.isArray(embedding) ||
      embedding.length !== this.embeddingDimensions ||
      !embedding.every(
        (value) => typeof value === "number" && Number.isFinite(value),
      )
    ) {
      throw new ValidationError(
        "MEMORY_UNAVAILABLE",
        `Memory candidate embedding must contain ${this.embeddingDimensions} finite values.`,
      );
    }
    if (signal?.aborted) {
      throw new ValidationError("RUN_CANCELLED", "Memory staging cancelled.");
    }
    const request = {
      stepId: deterministicStageStepId(grant.requestId),
      candidate,
      embeddingModelKey: this.embeddingModelKey,
      embedding,
    };
    return this.systemPort.stageMemory(request, grant);
  }

  async storeAutomaticCandidate({ candidate, grant, signal = null }) {
    if (!this.embeddingModelKey) {
      throw new ValidationError(
        "MEMORY_UNAVAILABLE",
        "Vector Memory embedding model key is not configured.",
      );
    }
    const embedding = await this.modelProvider.embed(
      { text: candidate.value, purpose: "document" },
      { signal },
    );
    if (
      !Array.isArray(embedding) ||
      embedding.length !== this.embeddingDimensions ||
      !embedding.every(
        (value) => typeof value === "number" && Number.isFinite(value),
      )
    ) {
      throw new ValidationError(
        "MEMORY_UNAVAILABLE",
        `Automatic Memory embedding must contain ${this.embeddingDimensions} finite values.`,
      );
    }
    if (signal?.aborted) {
      throw new ValidationError(
        "RUN_CANCELLED",
        "Automatic Memory policy cancelled.",
      );
    }
    return this.systemPort.autoStoreMemory(
      {
        stepId: deterministicAutoStoreStepId(grant.requestId),
        candidate,
        embeddingModelKey: this.embeddingModelKey,
        embedding,
      },
      grant,
      { signal },
    );
  }
}

function deterministicStageStepId(requestId) {
  const bytes = crypto
    .createHash("sha256")
    .update(`gf-web-app/rev4/memory-stage/${requestId}`)
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function deterministicAutoStoreStepId(requestId) {
  const bytes = crypto
    .createHash("sha256")
    .update(`gf-web-app/rev4/memory-auto-store/${requestId}`)
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
