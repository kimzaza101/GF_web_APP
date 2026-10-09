/**
 * Memory Extractor
 * Phase C0 Draft
 *
 * Extracts candidate memory facts from completed verified turns and stages them
 * through SystemPort for explicit user consent / System review.
 */

import crypto from "node:crypto";

export class MemoryExtractor {
  constructor(systemPort) {
    this.systemPort = systemPort;
  }

  extractCandidate({ coreInput, grant }) {
    const text = coreInput.input.text;

    // Detect explicit remember intents
    const match = text.match(/(?:จำว่า|ช่วยจำว่า|อย่าลืมว่า)\s*(.+)/u);
    if (!match) {
      return null;
    }

    const value = match[1].trim();
    if (!value) {
      return null;
    }

    const candidate = {
      candidateId: crypto.randomUUID(),
      value,
      kind: "user_preference",
      sourceMessageIds: [coreInput.messageId],
      validFrom: coreInput.referenceNow,
    };

    return candidate;
  }

  async stageCandidate({ candidate, grant }) {
    return this.systemPort.stageMemory(candidate, grant);
  }
}
