/**
 * HTTP SystemPort Client
 *
 * Implements SystemPort over loopback HTTP communicating with NestJS System.
 */

import crypto from "node:crypto";
import { SystemPort } from "./system-port.mjs";
import {
  ERROR_CODES,
  validateToolReceipt,
  ValidationError,
} from "./contracts.mjs";

function memorySearchStepId(requestId) {
  const bytes = crypto
    .createHash("sha256")
    .update(`gf-web-app/rev4/memory-search/${requestId}`)
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function documentSearchStepId(requestId) {
  const bytes = crypto
    .createHash("sha256")
    .update(`gf-web-app/rev4/document-search/${requestId}`)
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export class HttpSystemPort extends SystemPort {
  constructor(options = {}) {
    super();
    this.systemBaseUrl =
      options.systemBaseUrl ||
      process.env.SYSTEM_BASE_URL ||
      "http://127.0.0.1:3000";
    this.token = options.token || process.env.SYSTEM_INTERNAL_TOKEN || "";
    this.embeddingModelKey = options.embeddingModelKey || "";
  }

  privateHeaders() {
    const headers = { "Content-Type": "application/json" };
    if (this.token) {
      headers["Authorization"] = `Bearer ${this.token}`;
    }
    return headers;
  }

  async executeTool(proposal, grant) {
    const url = `${this.systemBaseUrl}/internal/rev4/execute-tool`;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: this.privateHeaders(),
        body: JSON.stringify({ proposal, grant }),
      });
      if (!res.ok) {
        let responseCode;
        try {
          const payload = await res.json();
          responseCode = payload?.errorCode ?? payload?.code;
        } catch {
          responseCode = undefined;
        }
        const code = ERROR_CODES.includes(responseCode)
          ? responseCode
          : res.status === 401 || res.status === 403
            ? "UNAUTHORIZED"
            : "MODEL_UNAVAILABLE";
        throw new ValidationError(
          code,
          `SystemPort executeTool returned HTTP ${res.status}.`,
        );
      }
      const receipt = await res.json();
      validateToolReceipt(receipt);
      return receipt;
    } catch (err) {
      if (err instanceof ValidationError) {
        throw err;
      }
      throw new ValidationError(
        "MODEL_UNAVAILABLE",
        `SystemPort executeTool error: ${err.message}`,
      );
    }
  }

  async searchContext(query, grant) {
    const url = `${this.systemBaseUrl}/internal/rev4/search-context`;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: this.privateHeaders(),
        body: JSON.stringify({ query, grant }),
      });
      if (!res.ok) return [];
      const data = await res.json();
      return Array.isArray(data.candidates) ? data.candidates : [];
    } catch {
      return [];
    }
  }

  async searchVector({ queryVector, limit, grant, signal = null }) {
    const url = `${this.systemBaseUrl}/internal/rev4/search-context`;
    if (!this.embeddingModelKey) {
      throw new ValidationError(
        "MEMORY_UNAVAILABLE",
        "Vector memory embedding model key is not configured.",
      );
    }
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: this.privateHeaders(),
        body: JSON.stringify({
          stepId: memorySearchStepId(grant.requestId),
          queryVector,
          embeddingModelKey: this.embeddingModelKey,
          maxResults: limit,
          grant,
        }),
        signal,
      });
      if (!res.ok) {
        let code;
        try {
          const payload = await res.json();
          code = payload?.code ?? payload?.errorCode;
        } catch {
          code = undefined;
        }
        const errorCode = ERROR_CODES.includes(code)
          ? code
          : res.status === 401 || res.status === 403
            ? "UNAUTHORIZED"
            : "MEMORY_UNAVAILABLE";
        throw new ValidationError(
          errorCode,
          `SystemPort vector search returned HTTP ${res.status}.`,
        );
      }
      const payload = await res.json();
      if (!Array.isArray(payload?.items) || payload.items.length > limit) {
        throw new ValidationError(
          "CONTRACT_MISMATCH",
          "SystemPort vector search returned an invalid item set.",
        );
      }
      return payload.items;
    } catch (err) {
      if (err instanceof ValidationError) throw err;
      throw new ValidationError(
        "MEMORY_UNAVAILABLE",
        `SystemPort vector search error: ${err.message}`,
      );
    }
  }

  async searchDocuments({ query, grant, limit = 5, signal = null }) {
    const url = `${this.systemBaseUrl}/internal/rev4/search-documents`;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: this.privateHeaders(),
        body: JSON.stringify({
          stepId: documentSearchStepId(grant.requestId),
          query,
          maxResults: Math.min(limit, 5),
          grant,
        }),
        signal,
      });
      const payload = await res.json();
      if (!res.ok) {
        const code = payload?.code ?? payload?.errorCode;
        const errorCode = ERROR_CODES.includes(code)
          ? code
          : res.status === 401 || res.status === 403
            ? "UNAUTHORIZED"
            : "DOCUMENTS_UNAVAILABLE";
        throw new ValidationError(
          errorCode,
          `SystemPort searchDocuments returned HTTP ${res.status}.`,
        );
      }
      if (
        !Array.isArray(payload?.items) ||
        payload.items.length > Math.min(limit, 5)
      ) {
        throw new ValidationError(
          "CONTRACT_MISMATCH",
          "SystemPort document search returned an invalid item set.",
        );
      }
      return payload.items;
    } catch (err) {
      if (err instanceof ValidationError) throw err;
      throw new ValidationError(
        "DOCUMENTS_UNAVAILABLE",
        `SystemPort searchDocuments error: ${err.message}`,
      );
    }
  }

  async stageMemory(request, grant) {
    const url = `${this.systemBaseUrl}/internal/rev4/stage-memory`;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: this.privateHeaders(),
        body: JSON.stringify({ ...request, grant }),
      });
      if (!res.ok) {
        let responseCode;
        try {
          const payload = await res.json();
          responseCode = payload?.code ?? payload?.errorCode;
        } catch {
          responseCode = undefined;
        }
        const code = ERROR_CODES.includes(responseCode)
          ? responseCode
          : res.status === 401 || res.status === 403
            ? "UNAUTHORIZED"
            : "MEMORY_UNAVAILABLE";
        throw new ValidationError(
          code,
          `SystemPort stageMemory returned HTTP ${res.status}.`,
        );
      }
      return await res.json();
    } catch (err) {
      if (err instanceof ValidationError) throw err;
      throw new ValidationError(
        "MODEL_UNAVAILABLE",
        `SystemPort stageMemory error: ${err.message}`,
      );
    }
  }

  async autoStoreMemory(request, grant, options = {}) {
    const url = `${this.systemBaseUrl}/internal/rev4/auto-store-memory`;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: this.privateHeaders(),
        body: JSON.stringify({ ...request, grant }),
        signal: options.signal,
      });
      const payload = await res.json();
      if (!res.ok) {
        const code = ERROR_CODES.includes(payload?.code ?? payload?.errorCode)
          ? (payload.code ?? payload.errorCode)
          : res.status === 401 || res.status === 403
            ? "UNAUTHORIZED"
            : "MEMORY_UNAVAILABLE";
        throw new ValidationError(
          code,
          `SystemPort autoStoreMemory returned HTTP ${res.status}.`,
        );
      }
      if (
        !["stored", "updated", "ignored"].includes(payload?.action) ||
        typeof payload?.reason !== "string" ||
        typeof payload?.receiptId !== "string" ||
        !(payload?.memoryId === null || typeof payload?.memoryId === "string")
      ) {
        throw new ValidationError(
          "CONTRACT_MISMATCH",
          "SystemPort autoStoreMemory returned an invalid policy receipt.",
        );
      }
      return payload;
    } catch (err) {
      if (err instanceof ValidationError) throw err;
      throw new ValidationError(
        "MEMORY_UNAVAILABLE",
        `SystemPort autoStoreMemory error: ${err.message}`,
      );
    }
  }

  async publishAudio(bytes, metadata, grant, options = {}) {
    const url = `${this.systemBaseUrl}/internal/rev4/publish-audio`;
    try {
      const base64 = Buffer.from(bytes).toString("base64");
      const res = await fetch(url, {
        method: "POST",
        headers: this.privateHeaders(),
        body: JSON.stringify({ ...metadata, audioBase64: base64, grant }),
        signal: options.signal,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new ValidationError(
          res.status === 401 || res.status === 403
            ? "UNAUTHORIZED"
            : "AUDIO_UNAVAILABLE",
          `SystemPort publishAudio returned HTTP ${res.status}.`,
        );
      }
      if (typeof data?.audioObjectId !== "string") {
        throw new ValidationError(
          "CONTRACT_MISMATCH",
          "SystemPort publishAudio returned an invalid receipt.",
        );
      }
      return data.audioObjectId;
    } catch (err) {
      if (err instanceof ValidationError) throw err;
      throw new ValidationError(
        "AUDIO_UNAVAILABLE",
        `SystemPort publishAudio error: ${err.message}`,
      );
    }
  }
}
