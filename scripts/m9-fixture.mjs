// Synthetic only. The schema is taken from the reviewed v7 git source, never
// from a running database or any personal-data directory.
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { EXPORT_ROOT, privateDirectory } from "./m9-common.mjs";
import { exportSqlcipher } from "./m9-export-sqlcipher.mjs";

export async function fixture() {
  const root = privateDirectory(
    path.join(EXPORT_ROOT, `synthetic-${randomUUID()}`),
  );
  const dbPath = path.join(root, "fixture.copy.sqlite");
  // Frozen schema-v7 DDL; tests work without a legacy git ref or checkout.
  const schema = String.raw`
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
      `;
  const db = new DatabaseSync(dbPath);
  db.exec(schema);
  db.exec("PRAGMA user_version=7; PRAGMA foreign_keys=ON;");
  const owner = "synthetic-pc-owner";
  const ids = Object.fromEntries(
    [
      "task",
      "event",
      "note",
      "reminder",
      "conversation",
      "message",
      "liveMessage",
      "run",
      "liveRun",
      "request",
      "liveRequest",
      "file",
      "chunk",
      "oldMemory",
      "memory",
      "deletedMemory",
      "factGroup",
      "audit",
    ].map((key) => [key, randomUUID()]),
  );
  const timestamp = "2026-11-02T01:02:03.000Z";
  const times = { created_at: timestamp, updated_at: timestamp };
  const insert = (table, row) =>
    db
      .prepare(
        `INSERT INTO ${table} (${Object.keys(row).join(",")}) VALUES (${Object.keys(
          row,
        )
          .map(() => "?")
          .join(",")})`,
      )
      .run(...Object.values(row));
  insert("profiles", {
    id: owner,
    display_name: "Synthetic Thai ทดสอบ",
    avatar_url: null,
    timezone: "Asia/Bangkok",
    locale: "th-TH",
    ...times,
  });
  insert("tasks", {
    id: ids.task,
    user_id: owner,
    title: "Synthetic task",
    description: null,
    status: "done",
    priority: "high",
    due_date: "2026-11-03",
    due_at: null,
    completed_at: timestamp,
    version: 7,
    idempotency_key: "fixture-key",
    idempotency_hash: "a".repeat(64),
    ...times,
  });
  insert("events", {
    id: ids.event,
    user_id: owner,
    title: "Synthetic event",
    description: null,
    start_at: timestamp,
    end_at: "2026-11-02T02:02:03.000Z",
    location: null,
    version: 3,
    ...times,
  });
  insert("notes", {
    id: ids.note,
    user_id: owner,
    title: "ทดสอบ",
    content: "Synthetic note ทดสอบ",
    version: 4,
    ...times,
  });
  insert("reminders", {
    id: ids.reminder,
    user_id: owner,
    title: "Synthetic reminder",
    remind_at: timestamp,
    status: "pending",
    target_type: "task",
    target_id: ids.task,
    ...times,
  });
  insert("rev4_conversations", {
    id: ids.conversation,
    owner_id: owner,
    title: "Synthetic conversation",
    ...times,
    deleted_at: null,
  });
  for (const live of [false, true]) {
    const run = live ? ids.liveRun : ids.run;
    const message = live ? ids.liveMessage : ids.message;
    insert("rev4_messages", {
      id: message,
      conversation_id: ids.conversation,
      owner_id: owner,
      run_id: run,
      role: "user",
      content: "Synthetic message",
      created_at: timestamp,
    });
    insert("rev4_runs", {
      id: run,
      request_id: live ? ids.liveRequest : ids.request,
      conversation_id: ids.conversation,
      owner_id: owner,
      device_id: "pc-device",
      user_message_id: message,
      idempotency_key: run,
      input_hash: "b".repeat(64),
      state: live ? "running" : "completed",
      epoch: 1,
      deadline_at: timestamp,
      error_code: null,
      ...times,
      terminal_at: live ? null : timestamp,
    });
    const eventJson = '{ "z": "ทดสอบ", "a": 1 }\n';
    insert("rev4_run_events", {
      run_id: run,
      seq: 1,
      event_json: eventJson,
      event_bytes: Buffer.byteLength(eventJson),
      created_at: timestamp,
    });
  }
  const receipt =
    '{ "signature": "synthetic-only", "payload": {"z":2, "a":1} }\n';
  for (const [jti, run] of [
    [`fixture-${ids.run}`, ids.run],
    [`orphan-${ids.run}`, "ai-run-text-id"],
  ])
    insert("rev4_tool_receipts", {
      jti,
      run_id: run,
      request_hash: "c".repeat(64),
      receipt_json: receipt,
      created_at: timestamp,
    });
  const blob = Buffer.from("Synthetic attachment bytes\nทดสอบ\0");
  insert("local_files", {
    id: ids.file,
    owner_id: owner,
    file_name: "synthetic.txt",
    size_bytes: blob.length,
    content: blob,
    created_at: timestamp,
    index_status: "indexed",
  });
  insert("local_document_chunks", {
    id: ids.chunk,
    file_id: ids.file,
    owner_id: owner,
    chunk_index: 0,
    start_offset: 0,
    end_offset: 10,
    content: "Synthetic chunk",
  });
  for (const [id, status, supersedes] of [
    [ids.oldMemory, "superseded", null],
    [ids.memory, "active", ids.oldMemory],
    [ids.deletedMemory, "deleted", null],
  ])
    insert("memory_items", {
      id,
      fact_group_id: ids.factGroup,
      owner_id: owner,
      kind: "preference",
      key: "synthetic-key",
      value: "Synthetic memory ทดสอบ",
      status,
      confidence: 0.9,
      source_conversation_id: null,
      source_message_id: null,
      source_run_id: null,
      source_created_at: null,
      ...times,
      valid_from: timestamp,
      valid_until: null,
      expires_at: null,
      supersedes_id: supersedes,
      version: 2,
    });
  insert("memory_deletion_audit", {
    operation_id: ids.audit,
    occurred_at: timestamp,
  });
  insert("memory_preferences", {
    owner_id: owner,
    search_enabled: 1,
    automatic_capture_enabled: 0,
    updated_at: timestamp,
  });
  insert("local_sessions", {
    token: "fixture-secret-not-exported",
    user_id: owner,
    device_id: "synthetic",
    created_at: timestamp,
    expires_at: timestamp,
  });
  insert("device_pairings", {
    pairing_code: "fixture-secret-pairing",
    user_id: owner,
    created_at: timestamp,
    expires_at: timestamp,
    used: 0,
  });
  insert("memory_embeddings", {
    item_id: ids.memory,
    embedding_model_key: "embeddinggemma/eg-ollama-rqd-v2-d512",
    dimensions: 512,
    vector_json: JSON.stringify(Array(512).fill(0.1)),
    updated_at: timestamp,
  });
  db.close();
  const output = await exportSqlcipher({
    dbPath,
    rev4Root: process.cwd(),
    synthetic: true,
    outputDirectory: path.join(root, "export"),
  });
  return { root, dbPath, ...output, owner, ids, timestamp, blob, receipt };
}

export function removeFixture(root) {
  const relative = path.relative(path.resolve(EXPORT_ROOT), path.resolve(root));
  if (
    !relative ||
    relative.startsWith("..") ||
    path.isAbsolute(relative) ||
    !path.basename(root).startsWith("synthetic-")
  )
    throw new Error("M9_UNSAFE_FIXTURE_CLEANUP");
  fs.rmSync(root, { recursive: true, force: true });
}
