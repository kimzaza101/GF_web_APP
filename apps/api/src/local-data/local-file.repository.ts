import { Inject, Injectable } from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import {
  LocalFileSchema,
  LOCAL_FILE_MAX_BYTES,
  LOCAL_FILE_UPLOAD_CHUNK_BYTES,
} from "@secretary/contracts";
import type { LocalFile } from "@secretary/contracts";
import { LocalDatabase } from "./database.js";
import type { SqliteRow } from "./sqlite-mapping.js";

const MAX_FILES_PER_OWNER = 100;
const MAX_BYTES_PER_OWNER = 128 * 1024 * 1024;
const MAX_ACTIVE_FILE_UPLOADS_PER_OWNER = 5;
const FILE_UPLOAD_TTL_MS = 30 * 60 * 1000;

type LocalFileRow = SqliteRow & {
  id: string;
  file_name: string;
  size_bytes: number;
  created_at: string;
  index_status: LocalFile["index_status"];
  content: Buffer;
};

export interface LocalDocumentChunkInput {
  chunkIndex: number;
  startOffset: number;
  endOffset: number;
  content: string;
}

export interface LocalDocumentSearchItem {
  fileId: string;
  fileName: string;
  chunkIndex: number;
  content: string;
}

export interface LocalFileUpload {
  upload_id: string;
  file_name: string;
  total_bytes: number;
  chunk_bytes: number;
  chunk_count: number;
  expires_at: string;
}

const MAX_INDEXED_CHARS_PER_OWNER = 10_000_000;
const MAX_DOCUMENT_CHUNKS_PER_OWNER = 20_000;
const QUERY_STOPWORDS = new Set([
  "help",
  "please",
  "about",
  "document",
  "documents",
  "file",
  "files",
  "summarize",
  "summary",
  "what",
  "which",
  "where",
  "this",
  "that",
  "from",
  "with",
  "the",
  "และ",
  "ช่วย",
  "เอกสาร",
  "ไฟล์",
  "สรุป",
  "เนื้อหา",
  "เกี่ยวกับ",
  "อะไร",
  "บ้าง",
  "พูดถึง",
  "หน่อย",
  "ให้หน่อย",
]);

@Injectable()
export class LocalFileRepository {
  private readonly db: LocalDatabase["db"];

  public constructor(@Inject(LocalDatabase) localDatabase: LocalDatabase) {
    this.db = localDatabase.db;
  }

  public list(ownerId: string): LocalFile[] {
    const rows = this.db
      .prepare(
        `SELECT id, file_name, size_bytes, created_at, index_status
         FROM local_files WHERE owner_id = ?
         ORDER BY created_at DESC, id DESC LIMIT ?`,
      )
      .all(ownerId, MAX_FILES_PER_OWNER) as LocalFileRow[];
    return rows.map(mapFile);
  }

  public create(
    ownerId: string,
    originalName: string,
    content: Buffer,
  ): LocalFile {
    if (content.length > LOCAL_FILE_MAX_BYTES) {
      throw new Error("LOCAL_FILE_TOO_LARGE");
    }
    const fileName = normalizeFileName(originalName);
    const now = new Date().toISOString();
    const id = randomUUID();
    return runImmediateTransaction(this.db, () => {
      const quota = this.db
        .prepare(
          `SELECT count(*) AS count, COALESCE(sum(size_bytes), 0) AS bytes
           FROM local_files WHERE owner_id = ?`,
        )
        .get(ownerId) as { count: number; bytes: number };
      if (Number(quota.count) >= MAX_FILES_PER_OWNER) {
        throw new Error("LOCAL_FILE_COUNT_LIMIT");
      }
      if (Number(quota.bytes) + content.length > MAX_BYTES_PER_OWNER) {
        throw new Error("LOCAL_FILE_QUOTA_EXCEEDED");
      }
      insertLocalFile(this.db, id, ownerId, fileName, content, now);
      const row = this.db
        .prepare(
          `SELECT id, file_name, size_bytes, created_at, index_status
           FROM local_files WHERE owner_id = ? AND id = ?`,
        )
        .get(ownerId, id) as LocalFileRow | undefined;
      if (!row) throw new Error("LOCAL_FILE_WRITE_FAILED");
      return mapFile(row);
    });
  }

  public beginUpload(
    ownerId: string,
    originalName: string,
    totalBytes: number,
  ): LocalFileUpload {
    if (!Number.isSafeInteger(totalBytes) || totalBytes < 0) {
      throw new Error("LOCAL_FILE_UPLOAD_SIZE_INVALID");
    }
    if (totalBytes > LOCAL_FILE_MAX_BYTES) {
      throw new Error("LOCAL_FILE_TOO_LARGE");
    }
    const fileName = normalizeFileName(originalName);
    const now = new Date();
    const createdAt = now.toISOString();
    const expiresAt = new Date(
      now.getTime() + FILE_UPLOAD_TTL_MS,
    ).toISOString();
    const uploadId = randomUUID();
    const chunkCount = Math.ceil(totalBytes / LOCAL_FILE_UPLOAD_CHUNK_BYTES);
    return runImmediateTransaction(this.db, () => {
      this.db
        .prepare("DELETE FROM local_file_uploads WHERE expires_at <= ?")
        .run(createdAt);
      const files = this.db
        .prepare(
          `SELECT count(*) AS count, COALESCE(sum(size_bytes), 0) AS bytes
           FROM local_files WHERE owner_id = ?`,
        )
        .get(ownerId) as { count: number; bytes: number };
      const uploads = this.db
        .prepare(
          `SELECT count(*) AS count, COALESCE(sum(total_bytes), 0) AS bytes
           FROM local_file_uploads WHERE owner_id = ? AND status = 'uploading'`,
        )
        .get(ownerId) as { count: number; bytes: number };
      if (Number(uploads.count) >= MAX_ACTIVE_FILE_UPLOADS_PER_OWNER) {
        throw new Error("LOCAL_FILE_UPLOAD_COUNT_LIMIT");
      }
      if (Number(files.count) + Number(uploads.count) >= MAX_FILES_PER_OWNER) {
        throw new Error("LOCAL_FILE_COUNT_LIMIT");
      }
      if (
        Number(files.bytes) + Number(uploads.bytes) + totalBytes >
        MAX_BYTES_PER_OWNER
      ) {
        throw new Error("LOCAL_FILE_QUOTA_EXCEEDED");
      }
      this.db
        .prepare(
          `INSERT INTO local_file_uploads
             (upload_id, owner_id, file_name, total_bytes, chunk_count,
              created_at, expires_at, status, result_file_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'uploading', NULL)`,
        )
        .run(
          uploadId,
          ownerId,
          fileName,
          totalBytes,
          chunkCount,
          createdAt,
          expiresAt,
        );
      return {
        upload_id: uploadId,
        file_name: fileName,
        total_bytes: totalBytes,
        chunk_bytes: LOCAL_FILE_UPLOAD_CHUNK_BYTES,
        chunk_count: chunkCount,
        expires_at: expiresAt,
      };
    });
  }

  public putUploadChunk(
    ownerId: string,
    uploadId: string,
    chunkIndex: number,
    content: Buffer,
    expectedSha256: string,
  ): boolean {
    if (
      !Number.isSafeInteger(chunkIndex) ||
      chunkIndex < 0 ||
      content.length < 1 ||
      content.length > LOCAL_FILE_UPLOAD_CHUNK_BYTES
    ) {
      throw new Error("LOCAL_FILE_UPLOAD_CHUNK_INVALID");
    }
    const actualSha256 = createHash("sha256").update(content).digest("hex");
    if (actualSha256 !== expectedSha256) {
      throw new Error("LOCAL_FILE_UPLOAD_CHUNK_HASH_MISMATCH");
    }
    return runImmediateTransaction(this.db, () => {
      const upload = this.db
        .prepare(
          `SELECT total_bytes, chunk_count, expires_at, status
           FROM local_file_uploads WHERE owner_id = ? AND upload_id = ?`,
        )
        .get(ownerId, uploadId) as
        | {
            total_bytes: number;
            chunk_count: number;
            expires_at: string;
            status: string;
          }
        | undefined;
      if (
        !upload ||
        upload.status !== "uploading" ||
        Date.parse(upload.expires_at) <= Date.now()
      ) {
        return false;
      }
      if (chunkIndex >= Number(upload.chunk_count)) {
        throw new Error("LOCAL_FILE_UPLOAD_CHUNK_INVALID");
      }
      const expectedLength = Math.min(
        LOCAL_FILE_UPLOAD_CHUNK_BYTES,
        Number(upload.total_bytes) - chunkIndex * LOCAL_FILE_UPLOAD_CHUNK_BYTES,
      );
      if (content.length !== expectedLength) {
        throw new Error("LOCAL_FILE_UPLOAD_CHUNK_INVALID");
      }
      const existing = this.db
        .prepare(
          `SELECT sha256, content FROM local_file_upload_chunks
           WHERE owner_id = ? AND upload_id = ? AND chunk_index = ?`,
        )
        .get(ownerId, uploadId, chunkIndex) as
        { sha256: string; content: Buffer } | undefined;
      if (existing) {
        if (
          existing.sha256 === actualSha256 &&
          existing.content.equals(content)
        ) {
          return true;
        }
        throw new Error("LOCAL_FILE_UPLOAD_CHUNK_CONFLICT");
      }
      this.db
        .prepare(
          `INSERT INTO local_file_upload_chunks
             (upload_id, owner_id, chunk_index, content, sha256)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(uploadId, ownerId, chunkIndex, content, actualSha256);
      return true;
    });
  }

  public completeUpload(ownerId: string, uploadId: string): LocalFile | null {
    return runImmediateTransaction(this.db, () => {
      const upload = this.db
        .prepare(
          `SELECT file_name, total_bytes, chunk_count, expires_at, status,
                  result_file_id
           FROM local_file_uploads WHERE owner_id = ? AND upload_id = ?`,
        )
        .get(ownerId, uploadId) as
        | {
            file_name: string;
            total_bytes: number;
            chunk_count: number;
            expires_at: string;
            status: string;
            result_file_id: string | null;
          }
        | undefined;
      if (!upload) return null;
      if (upload.status === "completed") {
        if (!upload.result_file_id) return null;
        const completed = this.db
          .prepare(
            `SELECT id, file_name, size_bytes, created_at, index_status
             FROM local_files WHERE owner_id = ? AND id = ?`,
          )
          .get(ownerId, upload.result_file_id) as LocalFileRow | undefined;
        return completed ? mapFile(completed) : null;
      }
      if (Date.parse(upload.expires_at) <= Date.now()) {
        this.db
          .prepare("DELETE FROM local_file_uploads WHERE upload_id = ?")
          .run(uploadId);
        return null;
      }
      const rows = this.db
        .prepare(
          `SELECT chunk_index, content FROM local_file_upload_chunks
           WHERE owner_id = ? AND upload_id = ? ORDER BY chunk_index ASC`,
        )
        .all(ownerId, uploadId) as Array<{
        chunk_index: number;
        content: Buffer;
      }>;
      if (rows.length !== Number(upload.chunk_count)) {
        throw new Error("LOCAL_FILE_UPLOAD_INCOMPLETE");
      }
      for (let index = 0; index < rows.length; index += 1) {
        if (Number(rows[index].chunk_index) !== index) {
          throw new Error("LOCAL_FILE_UPLOAD_INCOMPLETE");
        }
      }
      const content = Buffer.concat(
        rows.map((row) => Buffer.from(row.content)),
      );
      if (content.length !== Number(upload.total_bytes)) {
        throw new Error("LOCAL_FILE_UPLOAD_INCOMPLETE");
      }
      const now = new Date().toISOString();
      const fileCount = this.db
        .prepare("SELECT count(*) AS count FROM local_files WHERE owner_id = ?")
        .get(ownerId) as { count: number };
      const fileBytes = this.db
        .prepare(
          "SELECT COALESCE(sum(size_bytes), 0) AS bytes FROM local_files WHERE owner_id = ?",
        )
        .get(ownerId) as { bytes: number };
      if (Number(fileCount.count) >= MAX_FILES_PER_OWNER) {
        throw new Error("LOCAL_FILE_COUNT_LIMIT");
      }
      if (Number(fileBytes.bytes) + content.length > MAX_BYTES_PER_OWNER) {
        throw new Error("LOCAL_FILE_QUOTA_EXCEEDED");
      }
      const fileId = randomUUID();
      insertLocalFile(this.db, fileId, ownerId, upload.file_name, content, now);
      this.db
        .prepare(
          `UPDATE local_file_uploads SET status = 'completed', result_file_id = ?
           WHERE owner_id = ? AND upload_id = ? AND status = 'uploading'`,
        )
        .run(fileId, ownerId, uploadId);
      this.db
        .prepare(
          "DELETE FROM local_file_upload_chunks WHERE owner_id = ? AND upload_id = ?",
        )
        .run(ownerId, uploadId);
      const row = this.db
        .prepare(
          `SELECT id, file_name, size_bytes, created_at, index_status
           FROM local_files WHERE owner_id = ? AND id = ?`,
        )
        .get(ownerId, fileId) as LocalFileRow | undefined;
      return row ? mapFile(row) : null;
    });
  }

  public cancelUpload(ownerId: string, uploadId: string): boolean {
    const result = this.db
      .prepare(
        "DELETE FROM local_file_uploads WHERE owner_id = ? AND upload_id = ? AND status = 'uploading'",
      )
      .run(ownerId, uploadId);
    return result.changes === 1;
  }

  public purgeExpiredUploads(referenceNow = new Date()): number {
    return runImmediateTransaction(this.db, () => {
      const result = this.db
        .prepare("DELETE FROM local_file_uploads WHERE expires_at <= ?")
        .run(referenceNow.toISOString());
      return result.changes;
    });
  }

  public getContent(
    ownerId: string,
    id: string,
  ): (LocalFile & { content: Buffer }) | null {
    const row = this.db
      .prepare(
        `SELECT id, file_name, size_bytes, created_at, index_status, content
         FROM local_files WHERE owner_id = ? AND id = ?`,
      )
      .get(ownerId, id) as LocalFileRow | undefined;
    if (!row) return null;
    return { ...mapFile(row), content: Buffer.from(row.content) };
  }

  public get(ownerId: string, id: string): LocalFile | null {
    const row = this.db
      .prepare(
        `SELECT id, file_name, size_bytes, created_at, index_status
         FROM local_files WHERE owner_id = ? AND id = ?`,
      )
      .get(ownerId, id) as LocalFileRow | undefined;
    return row ? mapFile(row) : null;
  }

  public replaceDocumentChunks(
    ownerId: string,
    fileId: string,
    chunks: LocalDocumentChunkInput[],
  ): boolean {
    return runImmediateTransaction(this.db, () => {
      const file = this.db
        .prepare("SELECT id FROM local_files WHERE owner_id = ? AND id = ?")
        .get(ownerId, fileId);
      if (!file) return false;
      const existing = this.db
        .prepare(
          `SELECT COALESCE(sum(length(content)), 0) AS chars,
                  count(*) AS chunks
           FROM local_document_chunks
           WHERE owner_id = ? AND file_id != ?`,
        )
        .get(ownerId, fileId) as { chars: number; chunks: number };
      const chars = chunks.reduce(
        (sum, chunk) => sum + Array.from(chunk.content).length,
        0,
      );
      if (
        Number(existing.chars) + chars > MAX_INDEXED_CHARS_PER_OWNER ||
        Number(existing.chunks) + chunks.length > MAX_DOCUMENT_CHUNKS_PER_OWNER
      ) {
        this.db
          .prepare(
            "UPDATE local_files SET index_status = 'owner_quota_reached' WHERE owner_id = ? AND id = ? AND index_status != 'indexed'",
          )
          .run(ownerId, fileId);
        return false;
      }
      this.db
        .prepare(
          "DELETE FROM local_document_chunks WHERE owner_id = ? AND file_id = ?",
        )
        .run(ownerId, fileId);
      const insert = this.db.prepare(
        `INSERT INTO local_document_chunks
           (id, file_id, owner_id, chunk_index, start_offset, end_offset, content)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const chunk of chunks) {
        insert.run(
          randomUUID(),
          fileId,
          ownerId,
          chunk.chunkIndex,
          chunk.startOffset,
          chunk.endOffset,
          chunk.content,
        );
      }
      this.db
        .prepare(
          `UPDATE local_files SET index_status = 'indexed'
           WHERE owner_id = ? AND id = ?`,
        )
        .run(ownerId, fileId);
      return true;
    });
  }

  public setIndexStatus(
    ownerId: string,
    fileId: string,
    status: LocalFile["index_status"],
  ): void {
    this.db
      .prepare(
        "UPDATE local_files SET index_status = ? WHERE owner_id = ? AND id = ?",
      )
      .run(status, ownerId, fileId);
  }

  public searchDocuments(
    ownerId: string,
    query: string,
    limit: number,
  ): LocalDocumentSearchItem[] {
    const expression = buildDocumentFtsQuery(query);
    if (!expression) return [];
    const rows = this.db
      .prepare(
        `SELECT f.id AS file_id, f.file_name, c.chunk_index, c.content,
                bm25(local_document_chunks_fts) AS relevance
         FROM local_document_chunks_fts
         JOIN local_document_chunks c
           ON c.id = local_document_chunks_fts.chunk_id
         JOIN local_files f ON f.id = c.file_id
         WHERE local_document_chunks_fts MATCH ?
           AND c.owner_id = ? AND f.owner_id = ? AND f.index_status = 'indexed'
         ORDER BY relevance ASC, c.file_id ASC, c.chunk_index ASC
         LIMIT ?`,
      )
      .all(expression, ownerId, ownerId, limit) as Array<{
      file_id: string;
      file_name: string;
      chunk_index: number;
      content: string;
    }>;
    return rows.map((row) => ({
      fileId: row.file_id,
      fileName: row.file_name,
      chunkIndex: Number(row.chunk_index) + 1,
      content: row.content,
    }));
  }

  public delete(ownerId: string, id: string): boolean {
    const result = this.db
      .prepare("DELETE FROM local_files WHERE owner_id = ? AND id = ?")
      .run(ownerId, id);
    return result.changes === 1;
  }
}

function normalizeFileName(input: string): string {
  const basename =
    input.normalize("NFC").replaceAll("\\", "/").split("/").at(-1) ?? "";
  const cleaned = basename
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu, "_")
    .replace(/^\.+/u, "")
    .trim();
  const limited = Array.from(cleaned).slice(0, 128).join("");
  if (!limited || limited === "." || limited === "..") {
    throw new Error("LOCAL_FILE_NAME_INVALID");
  }
  return limited;
}

function insertLocalFile(
  db: LocalDatabase["db"],
  id: string,
  ownerId: string,
  fileName: string,
  content: Buffer,
  createdAt: string,
): void {
  db.prepare(
    `INSERT INTO local_files
       (id, owner_id, file_name, size_bytes, content, created_at, index_status)
     VALUES (?, ?, ?, ?, ?, ?, 'not_indexed')`,
  ).run(id, ownerId, fileName, content.length, content, createdAt);
}

function runImmediateTransaction<T>(
  db: LocalDatabase["db"],
  operation: () => T,
): T {
  db.exec("BEGIN IMMEDIATE;");
  try {
    const result = operation();
    db.exec("COMMIT;");
    return result;
  } catch (error) {
    try {
      db.exec("ROLLBACK;");
    } catch {
      // Preserve the original transaction error.
    }
    throw error;
  }
}

function mapFile(row: LocalFileRow): LocalFile {
  return LocalFileSchema.parse({
    id: row.id,
    file_name: row.file_name,
    size_bytes: Number(row.size_bytes),
    created_at: row.created_at,
    index_status: row.index_status,
  });
}

function buildDocumentFtsQuery(query: string): string {
  const normalized = query.normalize("NFC").toLocaleLowerCase().trim();
  if (!normalized || Array.from(normalized).length > 512) return "";
  const focused = normalized
    .replace(
      /(?:ช่วย|กรุณา|สรุป|ค้นหา|ค้น|อ่าน|เอกสาร|ไฟล์|เนื้อหา|เกี่ยวกับ|พูดถึง|อะไร|บ้าง|หน่อย|ให้หน่อย|please|summari[sz]e|search|find|read|document|documents|file|files|pdf|attachment|what|about|from|in|the|this|that)/giu,
      " ",
    )
    .trim();
  const terms = new Set<string>();
  const matches = focused.match(/[\p{Script=Thai}]+|[\p{L}\p{N}]+/gu) ?? [];
  for (const match of matches) {
    if (QUERY_STOPWORDS.has(match) || match.length < 3) continue;
    const chars = Array.from(match);
    if (/^[\p{Script=Thai}]+$/u.test(match) && chars.length > 9) {
      const trigrams = Array.from({ length: chars.length - 2 }, (_, index) =>
        chars.slice(index, index + 3).join(""),
      );
      const count = Math.min(10, trigrams.length);
      for (let index = 0; index < count; index += 1) {
        terms.add(
          trigrams[Math.floor((index * (trigrams.length - 1)) / (count - 1))],
        );
      }
    } else {
      terms.add(match);
    }
  }
  return [...terms]
    .slice(0, 10)
    .map((term) => `"${term.replaceAll('"', '""')}"`)
    .join(" OR ");
}
