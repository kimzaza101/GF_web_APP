import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { Injectable } from "@nestjs/common";
import type { LocalFile } from "@secretary/contracts";
import {
  LocalFileRepository,
  type LocalDocumentChunkInput,
} from "./local-file.repository.js";

const MAX_DOCUMENT_CHARS = 250_000;
const MAX_EXTRACTOR_OUTPUT_BYTES = 1_048_576;
const MAX_CHUNK_CHARS = 1_200;
const CHUNK_OVERLAP_CHARS = 120;
const PDF_TIMEOUT_MS = 12_000;
const SUPPORTED_TEXT_EXTENSIONS = new Set([
  ".txt",
  ".md",
  ".markdown",
  ".csv",
  ".json",
  ".log",
]);

const PDFTOTEXT_EXECUTABLE =
  process.env.LOCAL_DOCUMENT_PDFTOTEXT_PATH || "pdftotext";

@Injectable()
export class LocalDocumentIndexer {
  public constructor(private readonly files: LocalFileRepository) {}

  public async index(
    ownerId: string,
    fileId: string,
  ): Promise<LocalFile | null> {
    const item = await this.files.getContent(ownerId, fileId);
    if (!item) return null;

    await this.files.setIndexStatus(ownerId, fileId, "pending");
    try {
      const extension = extensionOf(item.file_name);
      if (extension === ".pdf") {
        const text = await extractPdfText(item.content);
        return await this.saveText(ownerId, fileId, text);
      }
      if (!SUPPORTED_TEXT_EXTENSIONS.has(extension)) {
        return await this.setStatus(ownerId, fileId, "unsupported_type");
      }
      let text: string;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(item.content);
      } catch {
        return await this.setStatus(ownerId, fileId, "invalid_text");
      }
      return await this.saveText(ownerId, fileId, text);
    } catch (error) {
      if (error instanceof DocumentIndexError) {
        return await this.setStatus(ownerId, fileId, error.indexStatus);
      }
      return await this.setStatus(ownerId, fileId, "failed");
    }
  }

  private async saveText(
    ownerId: string,
    fileId: string,
    source: string,
  ): Promise<LocalFile | null> {
    const text = normalizeText(source);
    const characters = Array.from(text);
    if (!characters.length)
      return await this.setStatus(ownerId, fileId, "empty");
    if (characters.length > MAX_DOCUMENT_CHARS) {
      return await this.setStatus(ownerId, fileId, "too_large");
    }
    const chunks = splitDocumentIntoChunks(characters);
    if (!(await this.files.replaceDocumentChunks(ownerId, fileId, chunks))) {
      return await this.files.get(ownerId, fileId);
    }
    return await this.files.get(ownerId, fileId);
  }

  private async setStatus(
    ownerId: string,
    fileId: string,
    status: LocalFile["index_status"],
  ): Promise<LocalFile | null> {
    await this.files.setIndexStatus(ownerId, fileId, status);
    return await this.files.get(ownerId, fileId);
  }
}

export function splitDocumentIntoChunks(
  characters: string[],
): LocalDocumentChunkInput[] {
  const chunks: LocalDocumentChunkInput[] = [];
  let start = 0;
  while (start < characters.length) {
    let end = Math.min(start + MAX_CHUNK_CHARS, characters.length);
    if (end < characters.length) {
      const windowStart = Math.max(start + 800, end - 240);
      const preferred = characters.slice(windowStart, end).lastIndexOf("\n");
      if (preferred >= 0)
        end = Math.max(start + 1, windowStart + preferred + 1);
    }
    const content = characters.slice(start, end).join("");
    if (content.trim()) {
      chunks.push({
        chunkIndex: chunks.length,
        startOffset: start,
        endOffset: end,
        content,
      });
    }
    if (end >= characters.length) break;
    start = Math.max(start + 1, end - CHUNK_OVERLAP_CHARS);
  }
  return chunks;
}

function normalizeText(source: string): string {
  return source
    .normalize("NFC")
    .replace(/\r\n?/gu, "\n")
    .replace(/\f/gu, "\n")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/gu, " ")
    .replace(/\uFEFF/gu, "");
}

function extensionOf(fileName: string): string {
  const index = fileName.lastIndexOf(".");
  return index < 0 ? "" : fileName.slice(index).toLocaleLowerCase();
}

async function extractPdfText(content: Buffer): Promise<string> {
  return new Promise((resolve, reject) => {
    let child: ChildProcessWithoutNullStreams;
    try {
      child = spawn(
        PDFTOTEXT_EXECUTABLE,
        ["-enc", "UTF-8", "-layout", "-", "-"],
        {
          shell: false,
          windowsHide: true,
          stdio: ["pipe", "pipe", "pipe"],
        },
      );
    } catch {
      reject(new DocumentIndexError("extractor_unavailable"));
      return;
    }

    const stdout: Buffer[] = [];
    let outputBytes = 0;
    let settled = false;
    const timer = setTimeout(() => {
      child.kill();
      finish(new DocumentIndexError("failed"));
    }, PDF_TIMEOUT_MS);

    const finish = (error?: Error, value?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(value ?? "");
    };

    child.stdout.on("data", (chunk: Buffer) => {
      outputBytes += chunk.length;
      if (outputBytes > MAX_EXTRACTOR_OUTPUT_BYTES) {
        child.kill();
        finish(new DocumentIndexError("too_large"));
        return;
      }
      stdout.push(Buffer.from(chunk));
    });
    child.once("error", (error: NodeJS.ErrnoException) => {
      finish(
        new DocumentIndexError(
          error.code === "ENOENT" ? "extractor_unavailable" : "failed",
        ),
      );
    });
    child.once("close", (code: number | null) => {
      if (code !== 0) {
        finish(new DocumentIndexError("failed"));
        return;
      }
      finish(undefined, Buffer.concat(stdout).toString("utf8"));
    });
    child.stdin.once("error", () => finish(new DocumentIndexError("failed")));
    child.stdin.end(content);
  });
}

class DocumentIndexError extends Error {
  public constructor(
    public readonly indexStatus: Extract<
      LocalFile["index_status"],
      "extractor_unavailable" | "failed" | "too_large"
    >,
  ) {
    super(indexStatus);
  }
}
