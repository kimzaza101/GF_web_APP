import type BetterSqlite3 from "better-sqlite3-multiple-ciphers";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Injectable, Optional } from "@nestjs/common";
import { openLocalSqliteDatabase } from "./database-key.js";

export const CURRENT_LOCAL_SCHEMA_VERSION = 10;

@Injectable()
export class LocalDatabase {
  private static instance: LocalDatabase | null = null;
  public readonly db: BetterSqlite3.Database;
  public readonly dbPath: string;

  private static resolveFinalPath(dbPath?: string): {
    projectRoot: string;
    finalPath: string;
  } {
    const projectRoot = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../../../..",
    );
    const configuredPath = dbPath || process.env.LOCAL_DB_PATH;
    const finalPath =
      configuredPath && path.isAbsolute(configuredPath)
        ? configuredPath
        : path.resolve(
            projectRoot,
            configuredPath || path.join(".local-data", "local_secretary.db"),
          );
    return { projectRoot, finalPath };
  }

  public constructor(@Optional() dbPath?: string) {
    const { projectRoot, finalPath } = LocalDatabase.resolveFinalPath(dbPath);
    this.dbPath = finalPath;

    const dir = path.dirname(finalPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    const existedBeforeOpen = fs.existsSync(finalPath);
    this.db = openLocalSqliteDatabase(finalPath, projectRoot);
    const schemaVersion = Number(
      this.db.pragma("user_version", { simple: true }),
    );
    if (schemaVersion > CURRENT_LOCAL_SCHEMA_VERSION) {
      this.db.close();
      throw new Error(
        `Local database schema ${schemaVersion} is newer than this application supports (${CURRENT_LOCAL_SCHEMA_VERSION}).`,
      );
    }
    if (existedBeforeOpen && schemaVersion === 0) {
      this.db.close();
      throw new Error(
        "Refusing to modify an existing unversioned local database. Use the reviewed migration/import path to create a new versioned database.",
      );
    }
    this.initPragmas();
    // Current-schema connections must not take a migration write lock on startup.
    // Eight independent WAL writers can otherwise queue identical DDL transactions.
    if (schemaVersion < CURRENT_LOCAL_SCHEMA_VERSION)
      this.initSchema(schemaVersion);
    LocalDatabase.instance = this;
  }

  public static getInstance(dbPath?: string): LocalDatabase {
    const { finalPath } = LocalDatabase.resolveFinalPath(dbPath);
    if (
      !LocalDatabase.instance ||
      !LocalDatabase.instance.db.open ||
      LocalDatabase.instance.dbPath !== finalPath
    ) {
      LocalDatabase.instance = new LocalDatabase(dbPath);
    }
    return LocalDatabase.instance;
  }

  private initPragmas(): void {
    this.db.exec("PRAGMA busy_timeout = 5000;");
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.db.exec("PRAGMA secure_delete = ON;");
  }

  private initSchema(previousSchemaVersion: number): void {
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      this.db.exec(`
      CREATE TABLE IF NOT EXISTS profiles (
        id TEXT PRIMARY KEY,
        display_name TEXT,
        avatar_url TEXT,
        timezone TEXT NOT NULL DEFAULT 'Asia/Bangkok',
        locale TEXT NOT NULL DEFAULT 'th-TH',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT,
        status TEXT NOT NULL CHECK(status IN ('todo', 'doing', 'done')),
        priority TEXT NOT NULL CHECK(priority IN ('low', 'medium', 'high')),
        due_date TEXT,
        due_at TEXT,
        completed_at TEXT,
        version INTEGER NOT NULL DEFAULT 1,
        idempotency_key TEXT,
        idempotency_hash TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        CHECK (
          (due_date IS NULL AND due_at IS NULL) OR
          (due_date IS NOT NULL AND due_at IS NULL) OR
          (due_date IS NULL AND due_at IS NOT NULL)
        )
      );

      CREATE INDEX IF NOT EXISTS idx_tasks_user_status ON tasks(user_id, status, created_at DESC);
      CREATE TABLE IF NOT EXISTS events (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT,
        start_at TEXT NOT NULL,
        end_at TEXT,
        location TEXT,
        version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_events_user_time ON events(user_id, start_at, end_at);

      CREATE TABLE IF NOT EXISTS device_calendar_links (
        owner_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        calendar_id TEXT NOT NULL,
        event_id TEXT NOT NULL,
        native_id TEXT,
        base_hash TEXT,
        PRIMARY KEY(owner_id, device_id, calendar_id, event_id),
        UNIQUE(owner_id, device_id, calendar_id, native_id)
      );

      CREATE TABLE IF NOT EXISTS phone_calendar_snapshots (
        owner_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        month TEXT NOT NULL,
        captured_at TEXT NOT NULL,
        received_at TEXT NOT NULL,
        calendar_name TEXT,
        payload TEXT NOT NULL,
        PRIMARY KEY(owner_id, device_id, month)
      );
      CREATE TABLE IF NOT EXISTS phone_calendar_requests (
        owner_id TEXT NOT NULL,
        month TEXT NOT NULL,
        device_key TEXT NOT NULL,
        request_id TEXT NOT NULL UNIQUE,
        requested_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        PRIMARY KEY(owner_id, month, device_key)
      );

      CREATE TABLE IF NOT EXISTS notes (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        title TEXT,
        content TEXT NOT NULL,
        version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_notes_user_created ON notes(user_id, created_at DESC);

      CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(
        id UNINDEXED,
        user_id UNINDEXED,
        title,
        content,
        tokenize = 'trigram'
      );

      CREATE TRIGGER IF NOT EXISTS notes_fts_after_insert
      AFTER INSERT ON notes BEGIN
        INSERT INTO notes_fts (id, user_id, title, content)
        VALUES (new.id, new.user_id, COALESCE(new.title, ''), new.content);
      END;

      CREATE TRIGGER IF NOT EXISTS notes_fts_after_delete
      AFTER DELETE ON notes BEGIN
        DELETE FROM notes_fts WHERE id = old.id;
      END;

      CREATE TRIGGER IF NOT EXISTS notes_fts_after_update
      AFTER UPDATE ON notes BEGIN
        DELETE FROM notes_fts WHERE id = old.id;
        INSERT INTO notes_fts (id, user_id, title, content)
        VALUES (new.id, new.user_id, COALESCE(new.title, ''), new.content);
      END;

      INSERT INTO notes_fts (id, user_id, title, content)
      SELECT n.id, n.user_id, COALESCE(n.title, ''), n.content
      FROM notes n
      WHERE NOT EXISTS (SELECT 1 FROM notes_fts f WHERE f.id = n.id);

      CREATE TABLE IF NOT EXISTS local_sessions (
        token TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS device_pairings (
        pairing_code TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        used INTEGER NOT NULL DEFAULT 0
      );

      -- Rev4 app sessions store only token hashes. The legacy local_sessions
      -- table above is retained for compatibility but is not used by P08.
      CREATE TABLE IF NOT EXISTS rev4_device_pairings (
        code_hash TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        used_at TEXT,
        failed_attempts INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS rev4_local_owner_binding (
        singleton_id INTEGER PRIMARY KEY CHECK(singleton_id = 1),
        owner_id TEXT NOT NULL,
        bound_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS rev4_pairing_rate_limits (
        source_hash TEXT PRIMARY KEY,
        window_started_at TEXT NOT NULL,
        attempts INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS rev4_device_sessions (
        session_id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        access_token_hash TEXT NOT NULL UNIQUE,
        access_expires_at TEXT NOT NULL,
        refresh_token_hash TEXT NOT NULL UNIQUE,
        refresh_expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        last_refreshed_at TEXT,
        revoked_at TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_rev4_device_sessions_owner
        ON rev4_device_sessions(owner_id, device_id, revoked_at);

      CREATE TABLE IF NOT EXISTS rev4_consumed_refresh_tokens (
        token_hash TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        consumed_at TEXT NOT NULL,
        FOREIGN KEY(session_id) REFERENCES rev4_device_sessions(session_id)
      );

      CREATE TABLE IF NOT EXISTS rev4_conversations (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_rev4_conversations_owner_updated
        ON rev4_conversations(owner_id, updated_at DESC, id);

      CREATE TABLE IF NOT EXISTS rev4_messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        run_id TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('user', 'assistant')),
        content TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(run_id, role),
        FOREIGN KEY(conversation_id) REFERENCES rev4_conversations(id)
      );

      CREATE INDEX IF NOT EXISTS idx_rev4_messages_conversation_created
        ON rev4_messages(owner_id, conversation_id, created_at, id);

      CREATE TABLE IF NOT EXISTS rev4_runs (
        id TEXT PRIMARY KEY,
        request_id TEXT NOT NULL UNIQUE,
        conversation_id TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        user_message_id TEXT NOT NULL UNIQUE,
        idempotency_key TEXT NOT NULL,
        input_hash TEXT NOT NULL,
        state TEXT NOT NULL CHECK(state IN ('accepted', 'running', 'completed', 'failed', 'cancelled')),
        epoch INTEGER NOT NULL DEFAULT 1,
        deadline_at TEXT NOT NULL,
        error_code TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        terminal_at TEXT,
        UNIQUE(owner_id, conversation_id, idempotency_key),
        FOREIGN KEY(conversation_id) REFERENCES rev4_conversations(id)
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_rev4_runs_one_active_per_conversation
        ON rev4_runs(owner_id, conversation_id)
        WHERE state IN ('accepted', 'running');

      CREATE INDEX IF NOT EXISTS idx_rev4_runs_owner_state
        ON rev4_runs(owner_id, state, updated_at DESC);

      CREATE TABLE IF NOT EXISTS rev4_run_events (
        run_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        event_json TEXT NOT NULL,
        event_bytes INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY(run_id, seq),
        FOREIGN KEY(run_id) REFERENCES rev4_runs(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_rev4_run_events_created_run
        ON rev4_run_events(created_at, run_id);

      CREATE TABLE IF NOT EXISTS rev4_tool_receipts (
        jti TEXT PRIMARY KEY,
        run_id TEXT,
        request_hash TEXT NOT NULL,
        receipt_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS rev4_write_confirmations (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        run_id TEXT NOT NULL,
        conversation_id TEXT NOT NULL,
        step_id TEXT NOT NULL,
        tool_name TEXT NOT NULL CHECK(tool_name IN (
          'tasks.create', 'tasks.update', 'tasks.complete',
          'events.create', 'events.update',
          'notes.create', 'notes.update'
        )),
        status TEXT NOT NULL CHECK(status IN (
          'pending', 'confirmed', 'cancelled', 'expired', 'conflict', 'failed'
        )) DEFAULT 'pending',
        summary TEXT NOT NULL,
        args_json TEXT NOT NULL,
        action_hash TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        decided_at TEXT,
        result_entity_id TEXT,
        error_code TEXT,
        receipt_json TEXT,
        UNIQUE(run_id, step_id)
      );

      CREATE INDEX IF NOT EXISTS idx_rev4_write_confirmations_owner_conversation
        ON rev4_write_confirmations(owner_id, conversation_id, created_at DESC, id);

      CREATE INDEX IF NOT EXISTS idx_rev4_write_confirmations_owner_status_expiry
        ON rev4_write_confirmations(owner_id, status, expires_at);

      CREATE TABLE IF NOT EXISTS reminders (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        title TEXT NOT NULL,
        remind_at TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('pending', 'fired', 'cancelled')) DEFAULT 'pending',
        target_type TEXT,
        target_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_reminders_user_due
        ON reminders(user_id, status, remind_at ASC);

      CREATE TABLE IF NOT EXISTS local_files (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        file_name TEXT NOT NULL CHECK(length(file_name) BETWEEN 1 AND 128),
        size_bytes INTEGER NOT NULL CHECK(size_bytes BETWEEN 0 AND 4194304),
        content BLOB NOT NULL CHECK(typeof(content) = 'blob' AND length(content) = size_bytes),
        created_at TEXT NOT NULL,
        index_status TEXT NOT NULL DEFAULT 'not_indexed' CHECK(index_status IN (
          'not_indexed', 'pending', 'indexed', 'unsupported_type', 'invalid_text',
          'empty', 'too_large', 'owner_quota_reached', 'extractor_unavailable', 'failed'
        ))
      );

      CREATE INDEX IF NOT EXISTS idx_local_files_owner_created
        ON local_files(owner_id, created_at DESC, id DESC);

      CREATE TABLE IF NOT EXISTS local_file_uploads (
        upload_id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        file_name TEXT NOT NULL CHECK(length(file_name) BETWEEN 1 AND 128),
        total_bytes INTEGER NOT NULL CHECK(total_bytes BETWEEN 0 AND 4194304),
        chunk_count INTEGER NOT NULL CHECK(chunk_count BETWEEN 0 AND 128),
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('uploading', 'completed')),
        result_file_id TEXT,
        FOREIGN KEY(result_file_id) REFERENCES local_files(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_local_file_uploads_owner_expiry
        ON local_file_uploads(owner_id, status, expires_at);

      CREATE TABLE IF NOT EXISTS local_file_upload_chunks (
        upload_id TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        chunk_index INTEGER NOT NULL CHECK(chunk_index BETWEEN 0 AND 127),
        content BLOB NOT NULL CHECK(typeof(content) = 'blob' AND length(content) BETWEEN 1 AND 32768),
        sha256 TEXT NOT NULL CHECK(length(sha256) = 64),
        PRIMARY KEY(upload_id, chunk_index),
        FOREIGN KEY(upload_id) REFERENCES local_file_uploads(upload_id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_local_file_upload_chunks_owner
        ON local_file_upload_chunks(owner_id, upload_id, chunk_index);

      CREATE TABLE IF NOT EXISTS local_document_chunks (
        id TEXT PRIMARY KEY,
        file_id TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        chunk_index INTEGER NOT NULL CHECK(chunk_index BETWEEN 0 AND 5000),
        start_offset INTEGER NOT NULL CHECK(start_offset >= 0),
        end_offset INTEGER NOT NULL CHECK(end_offset > start_offset),
        content TEXT NOT NULL CHECK(length(content) BETWEEN 1 AND 1800),
        UNIQUE(file_id, chunk_index),
        FOREIGN KEY(file_id) REFERENCES local_files(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_local_document_chunks_owner_file
        ON local_document_chunks(owner_id, file_id, chunk_index);

      CREATE VIRTUAL TABLE IF NOT EXISTS local_document_chunks_fts USING fts5(
        chunk_id UNINDEXED,
        owner_id UNINDEXED,
        file_id UNINDEXED,
        content,
        tokenize = 'trigram'
      );

      CREATE TRIGGER IF NOT EXISTS local_document_chunks_fts_after_insert
      AFTER INSERT ON local_document_chunks BEGIN
        INSERT INTO local_document_chunks_fts(chunk_id, owner_id, file_id, content)
        VALUES (new.id, new.owner_id, new.file_id, new.content);
      END;

      CREATE TRIGGER IF NOT EXISTS local_document_chunks_fts_after_update
      AFTER UPDATE ON local_document_chunks BEGIN
        DELETE FROM local_document_chunks_fts WHERE chunk_id = old.id;
        INSERT INTO local_document_chunks_fts(chunk_id, owner_id, file_id, content)
        VALUES (new.id, new.owner_id, new.file_id, new.content);
      END;

      CREATE TRIGGER IF NOT EXISTS local_document_chunks_fts_after_delete
      AFTER DELETE ON local_document_chunks BEGIN
        DELETE FROM local_document_chunks_fts WHERE chunk_id = old.id;
      END;

      INSERT INTO local_document_chunks_fts(chunk_id, owner_id, file_id, content)
      SELECT c.id, c.owner_id, c.file_id, c.content
      FROM local_document_chunks c
      WHERE NOT EXISTS (
        SELECT 1 FROM local_document_chunks_fts f WHERE f.chunk_id = c.id
      );

      CREATE TABLE IF NOT EXISTS memory_items (
        id TEXT PRIMARY KEY,
        fact_group_id TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        kind TEXT NOT NULL CHECK(kind IN (
          'preference', 'profile_fact', 'project', 'habit',
          'schedule_pattern', 'important_fact', 'open_loop', 'temporary_state'
        )),
        key TEXT CHECK(key IS NULL OR length(key) <= 128),
        value TEXT NOT NULL CHECK(length(value) BETWEEN 1 AND 2048),
        status TEXT NOT NULL CHECK(status IN (
          'pending', 'active', 'superseded', 'expired', 'deleted'
        )),
        confidence REAL NOT NULL CHECK(confidence >= 0 AND confidence <= 1),
        source_conversation_id TEXT,
        source_message_id TEXT,
        source_run_id TEXT,
        source_created_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        valid_from TEXT NOT NULL,
        valid_until TEXT,
        expires_at TEXT,
        supersedes_id TEXT,
        version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0),
        CHECK(valid_until IS NULL OR valid_until > valid_from),
        CHECK(
          (source_conversation_id IS NULL AND source_message_id IS NULL AND
           source_run_id IS NULL AND source_created_at IS NULL) OR
          (source_conversation_id IS NOT NULL AND source_message_id IS NOT NULL AND
           source_run_id IS NOT NULL AND source_created_at IS NOT NULL)
        ),
        FOREIGN KEY(supersedes_id) REFERENCES memory_items(id) ON DELETE SET NULL
      );

      CREATE INDEX IF NOT EXISTS idx_memory_owner_status_validity
        ON memory_items(owner_id, status, valid_from, valid_until, expires_at);
      CREATE INDEX IF NOT EXISTS idx_memory_owner_kind_key
        ON memory_items(owner_id, kind, key, status);
      CREATE INDEX IF NOT EXISTS idx_memory_source_conversation
        ON memory_items(owner_id, source_conversation_id);

      CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts USING fts5(
        item_id UNINDEXED,
        owner_id UNINDEXED,
        kind UNINDEXED,
        item_key,
        value,
        tokenize = 'trigram'
      );

      CREATE TRIGGER IF NOT EXISTS memory_fts_after_insert
      AFTER INSERT ON memory_items WHEN new.status = 'active' BEGIN
        INSERT INTO memory_fts(item_id, owner_id, kind, item_key, value)
        VALUES (new.id, new.owner_id, new.kind, COALESCE(new.key, ''), new.value);
      END;

      CREATE TRIGGER IF NOT EXISTS memory_fts_after_update
      AFTER UPDATE ON memory_items BEGIN
        DELETE FROM memory_fts WHERE item_id = old.id;
        INSERT INTO memory_fts(item_id, owner_id, kind, item_key, value)
        SELECT new.id, new.owner_id, new.kind, COALESCE(new.key, ''), new.value
        WHERE new.status = 'active';
      END;

      CREATE TRIGGER IF NOT EXISTS memory_fts_after_delete
      AFTER DELETE ON memory_items BEGIN
        DELETE FROM memory_fts WHERE item_id = old.id;
      END;

      INSERT INTO memory_fts(item_id, owner_id, kind, item_key, value)
      SELECT m.id, m.owner_id, m.kind, COALESCE(m.key, ''), m.value
      FROM memory_items m
      WHERE m.status = 'active'
        AND NOT EXISTS (SELECT 1 FROM memory_fts f WHERE f.item_id = m.id);

      CREATE TABLE IF NOT EXISTS memory_deletion_audit (
        operation_id TEXT PRIMARY KEY,
        occurred_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS memory_embeddings (
        item_id TEXT PRIMARY KEY,
        embedding_model_key TEXT NOT NULL CHECK(length(embedding_model_key) BETWEEN 1 AND 128),
        dimensions INTEGER NOT NULL CHECK(dimensions BETWEEN 1 AND 4096),
        vector_json TEXT NOT NULL CHECK(length(vector_json) <= 131072),
        updated_at TEXT NOT NULL,
        FOREIGN KEY(item_id) REFERENCES memory_items(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_memory_embeddings_model_dimensions
        ON memory_embeddings(embedding_model_key, dimensions);

      CREATE TABLE IF NOT EXISTS memory_preferences (
        owner_id TEXT PRIMARY KEY,
        search_enabled INTEGER NOT NULL DEFAULT 0 CHECK(search_enabled IN (0, 1)),
        automatic_capture_enabled INTEGER NOT NULL DEFAULT 0 CHECK(automatic_capture_enabled IN (0, 1)),
        updated_at TEXT NOT NULL
      );
      `);

      if (previousSchemaVersion < 2) {
        this.db.exec(`
          DROP INDEX IF EXISTS idx_tasks_user_idemp;
          CREATE UNIQUE INDEX idx_tasks_user_idemp
            ON tasks(user_id, idempotency_key)
            WHERE idempotency_key IS NOT NULL;
        `);
      }

      const eventColumns = this.db
        .prepare("PRAGMA table_info(events)")
        .all() as Array<{ name: string }>;
      if (!eventColumns.some((column) => column.name === "category")) {
        this.db.exec(
          "ALTER TABLE events ADD COLUMN category TEXT NOT NULL DEFAULT 'appointment' CHECK(category IN ('work','appointment','important','holiday','other'));",
        );
      }

      const localFileColumns = this.db
        .prepare("PRAGMA table_info(local_files)")
        .all() as Array<{ name: string }>;
      if (!localFileColumns.some((column) => column.name === "index_status")) {
        this.db.exec(`
          ALTER TABLE local_files ADD COLUMN index_status TEXT NOT NULL
            DEFAULT 'not_indexed'
            CHECK(index_status IN (
              'not_indexed', 'pending', 'indexed', 'unsupported_type', 'invalid_text',
              'empty', 'too_large', 'owner_quota_reached', 'extractor_unavailable', 'failed'
            ));
        `);
      }

      const receiptColumns = this.db
        .prepare("PRAGMA table_info(rev4_tool_receipts)")
        .all() as Array<{ name: string }>;
      if (!receiptColumns.some((column) => column.name === "run_id")) {
        this.db.exec("ALTER TABLE rev4_tool_receipts ADD COLUMN run_id TEXT;");
      }
      this.db.exec(
        "CREATE INDEX IF NOT EXISTS idx_rev4_tool_receipts_run_id ON rev4_tool_receipts(run_id);",
      );
      this.db.exec(
        "CREATE INDEX IF NOT EXISTS idx_rev4_tool_receipts_created_run ON rev4_tool_receipts(created_at, run_id);",
      );
      this.db.exec(`PRAGMA user_version = ${CURRENT_LOCAL_SCHEMA_VERSION};`);
      this.db.exec("COMMIT;");
    } catch (error) {
      try {
        this.db.exec("ROLLBACK;");
      } catch {
        // Preserve the schema initialization error.
      }
      throw error;
    }
  }
}
