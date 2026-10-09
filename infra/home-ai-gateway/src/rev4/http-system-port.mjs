/**
 * HTTP SystemPort Client
 *
 * Implements SystemPort over loopback HTTP communicating with NestJS System.
 */

import { SystemPort } from "./system-port.mjs";
import { ERROR_CODES, validateToolReceipt, ValidationError } from "./contracts.mjs";

export class HttpSystemPort extends SystemPort {
  constructor(options = {}) {
    super();
    this.systemBaseUrl = options.systemBaseUrl || process.env.SYSTEM_BASE_URL || "http://127.0.0.1:3000";
    this.token = options.token || process.env.SYSTEM_INTERNAL_TOKEN || "";
  }

  privateHeaders() {
    const headers = { "Content-Type": "application/json" };
    if (this.token) {
      headers["Authorization"] = `Bearer ${this.token}`;
    }
    return headers;
  }

  async executeTool(proposal, grant, coreInput = null) {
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
        throw new ValidationError(code, `SystemPort executeTool returned HTTP ${res.status}.`);
      }
      const receipt = await res.json();
      validateToolReceipt(receipt);
      return receipt;
    } catch (err) {
      if (err instanceof ValidationError) {
        throw err;
      }
      throw new ValidationError("MODEL_UNAVAILABLE", `SystemPort executeTool error: ${err.message}`);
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

  async stageMemory(candidate, grant) {
    const url = `${this.systemBaseUrl}/internal/rev4/stage-memory`;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: this.privateHeaders(),
        body: JSON.stringify({ candidate, grant }),
      });
      return await res.json();
    } catch (err) {
      throw new ValidationError("MODEL_UNAVAILABLE", `SystemPort stageMemory error: ${err.message}`);
    }
  }

  async publishAudio(bytes, metadata, grant) {
    const url = `${this.systemBaseUrl}/internal/rev4/publish-audio`;
    try {
      const base64 = Buffer.from(bytes).toString("base64");
      const res = await fetch(url, {
        method: "POST",
        headers: this.privateHeaders(),
        body: JSON.stringify({ audioBase64: base64, metadata, grant }),
      });
      const data = await res.json();
      return data.audioObjectId;
    } catch (err) {
      throw new ValidationError("AUDIO_UNAVAILABLE", `SystemPort publishAudio error: ${err.message}`);
    }
  }
}
