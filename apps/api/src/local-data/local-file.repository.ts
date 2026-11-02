import { Injectable, Optional } from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import {
  LocalFileSchema,
  LOCAL_FILE_MAX_BYTES,
  LOCAL_FILE_UPLOAD_CHUNK_BYTES,
} from "@secretary/contracts";
import type { LocalFile } from "@secretary/contracts";
import {
  type FileObjectStore,
  SupabaseFileObjectStore,
} from "./file-object-store.js";
import { PostgresDatabase } from "./postgres-database.js";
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
  storage_path?: string;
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
  private readonly db: PostgresDatabase;
  private readonly store: FileObjectStore;

  public constructor(
    @Optional() database?: PostgresDatabase,
    @Optional() store?: SupabaseFileObjectStore,
  ) {
    this.db = database ?? PostgresDatabase.getInstance();
    this.store = store ?? new SupabaseFileObjectStore();
  }

  public async list(ownerId: string): Promise<LocalFile[]> {
    const rows = (await this.db.all(
      `SELECT id, file_name, size_bytes, created_at, index_status
         FROM local_files WHERE owner_id = ?
         ORDER BY created_at DESC, id DESC LIMIT ?`,
      [ownerId, MAX_FILES_PER_OWNER],
    )) as LocalFileRow[];
    return rows.map(mapFile);
  }

  public async create(
    ownerId: string,
    originalName: string,
    content: Buffer,
  ): Promise<LocalFile> {
    if (content.length > LOCAL_FILE_MAX_BYTES) {
      throw new Error("LOCAL_FILE_TOO_LARGE");
    }
    const fileName = normalizeFileName(originalName);
    const now = new Date().toISOString();
    const id = randomUUID();
    return runImmediateTransaction(this.db, async () => {
      const quota = (await this.db.get(
        `SELECT count(*) AS count, COALESCE(sum(size_bytes), 0) AS bytes
           FROM local_files WHERE owner_id = ?`,
        [ownerId],
      )) as { count: number; bytes: number };
      if (Number(quota.count) >= MAX_FILES_PER_OWNER) {
        throw new Error("LOCAL_FILE_COUNT_LIMIT");
      }
      if (Number(quota.bytes) + content.length > MAX_BYTES_PER_OWNER) {
        throw new Error("LOCAL_FILE_QUOTA_EXCEEDED");
      }
      await insertLocalFile(
        this.db,
        this.store,
        id,
        ownerId,
        fileName,
        content,
        now,
      );
      const row = (await this.db.get(
        `SELECT id, file_name, size_bytes, created_at, index_status
           FROM local_files WHERE owner_id = ? AND id = ?`,
        [ownerId, id],
      )) as LocalFileRow | undefined;
      if (!row) throw new Error("LOCAL_FILE_WRITE_FAILED");
      return mapFile(row);
    });
  }

  public async beginUpload(
    ownerId: string,
    originalName: string,
    totalBytes: number,
  ): Promise<LocalFileUpload> {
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
    return runImmediateTransaction(this.db, async () => {
      await this.db.run(
        "DELETE FROM local_file_uploads WHERE expires_at <= ?",
        [createdAt],
      );
      const files = (await this.db.get(
        `SELECT count(*) AS count, COALESCE(sum(size_bytes), 0) AS bytes
           FROM local_files WHERE owner_id = ?`,
        [ownerId],
      )) as { count: number; bytes: number };
      const uploads = (await this.db.get(
        `SELECT count(*) AS count, COALESCE(sum(total_bytes), 0) AS bytes
           FROM local_file_uploads WHERE owner_id = ? AND status = 'uploading'`,
        [ownerId],
      )) as { count: number; bytes: number };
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
      await this.db.run(
        `INSERT INTO local_file_uploads
             (upload_id, owner_id, file_name, total_bytes, chunk_count,
              created_at, expires_at, status, result_file_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'uploading', NULL)`,
        [
          uploadId,
          ownerId,
          fileName,
          totalBytes,
          chunkCount,
          createdAt,
          expiresAt,
        ],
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

  public async putUploadChunk(
    ownerId: string,
    uploadId: string,
    chunkIndex: number,
    content: Buffer,
    expectedSha256: string,
  ): Promise<boolean> {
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
    return runImmediateTransaction(this.db, async () => {
      const upload = (await this.db.get(
        `SELECT total_bytes, chunk_count, expires_at, status
           FROM local_file_uploads WHERE owner_id = ? AND upload_id = ?`,
        [ownerId, uploadId],
      )) as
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
      const existing = (await this.db.get(
        `SELECT sha256, content FROM local_file_upload_chunks
           WHERE owner_id = ? AND upload_id = ? AND chunk_index = ?`,
        [ownerId, uploadId, chunkIndex],
      )) as { sha256: string; content: Buffer } | undefined;
      if (existing) {
        if (
          existing.sha256 === actualSha256 &&
          existing.content.equals(content)
        ) {
          return true;
        }
        throw new Error("LOCAL_FILE_UPLOAD_CHUNK_CONFLICT");
      }
      await this.db.run(
        `INSERT INTO local_file_upload_chunks
             (upload_id, owner_id, chunk_index, content, sha256)
           VALUES (?, ?, ?, ?, ?)`,
        [uploadId, ownerId, chunkIndex, content, actualSha256],
      );
      return true;
    });
  }

  public async completeUpload(
    ownerId: string,
    uploadId: string,
  ): Promise<LocalFile | null> {
    return runImmediateTransaction(this.db, async () => {
      const upload = (await this.db.get(
        `SELECT file_name, total_bytes, chunk_count, expires_at, status,
                  result_file_id
           FROM local_file_uploads WHERE owner_id = ? AND upload_id = ?`,
        [ownerId, uploadId],
      )) as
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
        const completed = (await this.db.get(
          `SELECT id, file_name, size_bytes, created_at, index_status
             FROM local_files WHERE owner_id = ? AND id = ?`,
          [ownerId, upload.result_file_id],
        )) as LocalFileRow | undefined;
        return completed ? mapFile(completed) : null;
      }
      if (Date.parse(upload.expires_at) <= Date.now()) {
        await this.db.run(
          "DELETE FROM local_file_uploads WHERE upload_id = ?",
          [uploadId],
        );
        return null;
      }
      const rows = (await this.db.all(
        `SELECT chunk_index, content FROM local_file_upload_chunks
           WHERE owner_id = ? AND upload_id = ? ORDER BY chunk_index ASC`,
        [ownerId, uploadId],
      )) as Array<{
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
      const fileCount = (await this.db.get(
        "SELECT count(*) AS count FROM local_files WHERE owner_id = ?",
        [ownerId],
      )) as { count: number };
      const fileBytes = (await this.db.get(
        "SELECT COALESCE(sum(size_bytes), 0) AS bytes FROM local_files WHERE owner_id = ?",
        [ownerId],
      )) as { bytes: number };
      if (Number(fileCount.count) >= MAX_FILES_PER_OWNER) {
        throw new Error("LOCAL_FILE_COUNT_LIMIT");
      }
      if (Number(fileBytes.bytes) + content.length > MAX_BYTES_PER_OWNER) {
        throw new Error("LOCAL_FILE_QUOTA_EXCEEDED");
      }
      const fileId = randomUUID();
      await insertLocalFile(
        this.db,
        this.store,
        fileId,
        ownerId,
        upload.file_name,
        content,
        now,
      );
      await this.db.run(
        `UPDATE local_file_uploads SET status = 'completed', result_file_id = ?
           WHERE owner_id = ? AND upload_id = ? AND status = 'uploading'`,
        [fileId, ownerId, uploadId],
      );
      await this.db.run(
        "DELETE FROM local_file_upload_chunks WHERE owner_id = ? AND upload_id = ?",
        [ownerId, uploadId],
      );
      const row = (await this.db.get(
        `SELECT id, file_name, size_bytes, created_at, index_status
           FROM local_files WHERE owner_id = ? AND id = ?`,
        [ownerId, fileId],
      )) as LocalFileRow | undefined;
      return row ? mapFile(row) : null;
    });
  }

  public async cancelUpload(
    ownerId: string,
    uploadId: string,
  ): Promise<boolean> {
    const result = await this.db.run(
      "DELETE FROM local_file_uploads WHERE owner_id = ? AND upload_id = ? AND status = 'uploading'",
      [ownerId, uploadId],
    );
    return result === 1;
  }

  public async purgeExpiredUploads(referenceNow = new Date()): Promise<number> {
    return runImmediateTransaction(this.db, async () => {
      const result = await this.db.run(
        "DELETE FROM local_file_uploads WHERE expires_at <= ?",
        [referenceNow.toISOString()],
      );
      return result;
    });
  }

  public async getContent(
    ownerId: string,
    id: string,
  ): Promise<(LocalFile & { content: Buffer }) | null> {
    const row = (await this.db.get(
      `SELECT id, file_name, size_bytes, created_at, index_status, storage_path
         FROM local_files WHERE owner_id = ? AND id = ?`,
      [ownerId, id],
    )) as LocalFileRow | undefined;
    if (!row) return null;
    return {
      ...mapFile(row),
      content: await this.store.get(String(row.storage_path)),
    };
  }

  public async get(ownerId: string, id: string): Promise<LocalFile | null> {
    const row = (await this.db.get(
      `SELECT id, file_name, size_bytes, created_at, index_status
         FROM local_files WHERE owner_id = ? AND id = ?`,
      [ownerId, id],
    )) as LocalFileRow | undefined;
    return row ? mapFile(row) : null;
  }

  public async replaceDocumentChunks(
    ownerId: string,
    fileId: string,
    chunks: LocalDocumentChunkInput[],
  ): Promise<boolean> {
    return runImmediateTransaction(this.db, async () => {
      const file = await this.db.get(
        "SELECT id FROM local_files WHERE owner_id = ? AND id = ?",
        [ownerId, fileId],
      );
      if (!file) return false;
      const existing = (await this.db.get(
        `SELECT COALESCE(sum(length(content)), 0) AS chars,
                  count(*) AS chunks
           FROM local_document_chunks
           WHERE owner_id = ? AND file_id != ?`,
        [ownerId, fileId],
      )) as { chars: number; chunks: number };
      const chars = chunks.reduce(
        (sum, chunk) => sum + Array.from(chunk.content).length,
        0,
      );
      if (
        Number(existing.chars) + chars > MAX_INDEXED_CHARS_PER_OWNER ||
        Number(existing.chunks) + chunks.length > MAX_DOCUMENT_CHUNKS_PER_OWNER
      ) {
        await this.db.run(
          "UPDATE local_files SET index_status = 'owner_quota_reached' WHERE owner_id = ? AND id = ? AND index_status != 'indexed'",
          [ownerId, fileId],
        );
        return false;
      }
      await this.db.run(
        "DELETE FROM local_document_chunks WHERE owner_id = ? AND file_id = ?",
        [ownerId, fileId],
      );
      for (const chunk of chunks) {
        await this.db.run(
          `INSERT INTO local_document_chunks
           (id, file_id, owner_id, chunk_index, start_offset, end_offset, content)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            randomUUID(),
            fileId,
            ownerId,
            chunk.chunkIndex,
            chunk.startOffset,
            chunk.endOffset,
            chunk.content,
          ],
        );
      }
      await this.db.run(
        `UPDATE local_files SET index_status = 'indexed'
           WHERE owner_id = ? AND id = ?`,
        [ownerId, fileId],
      );
      return true;
    });
  }

  public async setIndexStatus(
    ownerId: string,
    fileId: string,
    status: LocalFile["index_status"],
  ): Promise<void> {
    await this.db.run(
      "UPDATE local_files SET index_status = ? WHERE owner_id = ? AND id = ?",
      [status, ownerId, fileId],
    );
  }

  public async searchDocuments(
    ownerId: string,
    query: string,
    limit: number,
  ): Promise<LocalDocumentSearchItem[]> {
    const terms = buildDocumentSearchTerms(query);
    if (terms.length === 0) return [];
    // Chunks matching any term, ranked by how many terms they contain;
    // pg_trgm indexes replace the FTS5 table and bm25 ranking.
    const patterns = terms.map((term) => `%${term}%`);
    const rows = (await this.db.all(
      `SELECT f.id AS file_id, f.file_name, c.chunk_index, c.content,
              (SELECT count(*) FROM unnest(?::text[]) AS t(pattern)
                WHERE c.content ILIKE t.pattern) AS relevance
         FROM local_document_chunks c
         JOIN local_files f ON f.id = c.file_id
         WHERE c.content ILIKE ANY(?::text[])
           AND c.owner_id = ? AND f.owner_id = ? AND f.index_status = 'indexed'
         ORDER BY relevance DESC, c.file_id ASC, c.chunk_index ASC
         LIMIT ?`,
      [patterns, patterns, ownerId, ownerId, limit],
    )) as Array<{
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

  public async delete(ownerId: string, id: string): Promise<boolean> {
    const row = await this.db.get<{ storage_path: string }>(
      "DELETE FROM local_files WHERE owner_id = ? AND id = ? RETURNING storage_path",
      [ownerId, id],
    );
    if (!row) return false;
    // No DB cascade reaches Storage, so remove the object after the row.
    await this.store.remove(row.storage_path);
    return true;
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

async function insertLocalFile(
  db: PostgresDatabase,
  store: FileObjectStore,
  id: string,
  ownerId: string,
  fileName: string,
  content: Buffer,
  createdAt: string,
): Promise<void> {
  const storagePath = `${ownerId}/${id}`;
  // Upload before the row, which must name an existing object.
  // shortcut: a rollback after this insert leaves an orphan object; add a
  // Storage sweep if that ever shows up in practice.
  await store.put(storagePath, content);
  try {
    await db.run(
      `INSERT INTO local_files
         (id, owner_id, file_name, size_bytes, storage_path, created_at, index_status)
       VALUES (?, ?, ?, ?, ?, ?, 'not_indexed')`,
      [id, ownerId, fileName, content.length, storagePath, createdAt],
    );
  } catch (error) {
    await store.remove(storagePath).catch(() => undefined);
    throw error;
  }
}

async function runImmediateTransaction<T>(
  db: PostgresDatabase,
  operation: () => Promise<T>,
): Promise<T> {
  return db.transaction(async () => {
    // One file write lock, as SQLite's BEGIN IMMEDIATE gave.
    await db.run("SELECT pg_advisory_xact_lock(hashtext('local-files'))");
    return operation();
  });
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

function buildDocumentSearchTerms(query: string): string[] {
  const normalized = query.normalize("NFC").toLocaleLowerCase().trim();
  if (!normalized || Array.from(normalized).length > 512) return [];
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
  return [...terms].slice(0, 10);
}
