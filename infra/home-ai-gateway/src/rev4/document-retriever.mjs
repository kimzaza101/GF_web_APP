import { isUuid, ValidationError } from "./contracts.mjs";

const MAX_DOCUMENT_RESULTS = 5;

export class DocumentRetriever {
  constructor(systemPort) {
    if (!systemPort || typeof systemPort.searchDocuments !== "function") {
      throw new TypeError(
        "DocumentRetriever requires a SystemPort searchDocuments adapter.",
      );
    }
    this.systemPort = systemPort;
  }

  async retrieve({ query, grant, signal = null }) {
    if (
      !grant?.tools?.includes("documents.search") ||
      !grant?.serviceScopes?.includes("documents.search")
    ) {
      return [];
    }
    const boundedQuery = Array.from(String(query || "").normalize("NFC"))
      .slice(0, 512)
      .join("")
      .trim();
    if (!boundedQuery) return [];
    const items = await this.systemPort.searchDocuments({
      query: boundedQuery,
      grant,
      limit: MAX_DOCUMENT_RESULTS,
      signal,
    });
    if (!Array.isArray(items) || items.length > MAX_DOCUMENT_RESULTS) {
      throw new ValidationError(
        "CONTRACT_MISMATCH",
        "SystemPort document search returned an invalid item set.",
      );
    }
    return items.map((item) => {
      if (
        !item ||
        !isUuid(item.fileId) ||
        typeof item.fileName !== "string" ||
        item.fileName.length < 1 ||
        item.fileName.length > 128 ||
        !Number.isInteger(item.chunkIndex) ||
        item.chunkIndex < 1 ||
        item.chunkIndex > 5000 ||
        typeof item.content !== "string" ||
        item.content.length < 1 ||
        item.content.length > 1800
      ) {
        throw new ValidationError(
          "CONTRACT_MISMATCH",
          "SystemPort document search returned a malformed source chunk.",
        );
      }
      return {
        fileId: item.fileId,
        fileName: item.fileName,
        chunkIndex: item.chunkIndex,
        content: item.content,
      };
    });
  }
}
