import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

import { Injectable, Optional } from "@nestjs/common";

@Injectable()
export class LocalDatabase {
  private static instance: LocalDatabase | null = null;
  public readonly db: DatabaseSync;

  public constructor(@Optional() dbPath?: string) {
    const finalPath =
      dbPath ||
      process.env.LOCAL_DB_PATH ||
      path.resolve(process.cwd(), ".local-data", "local_secretary.db");

    const dir = path.dirname(finalPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    this.db = new DatabaseSync(finalPath);
    this.initPragmas();
    this.initSchema();
  }

  public static getInstance(dbPath?: string): LocalDatabase {
    if (!LocalDatabase.instance) {
      LocalDatabase.instance = new LocalDatabase(dbPath);
    }
    return LocalDatabase.instance;
  }

  private initPragmas(): void {
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.db.exec("PRAGMA busy_timeout = 5000;");
  }

  private initSchema(): void {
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
      CREATE INDEX IF NOT EXISTS idx_tasks_user_idemp ON tasks(user_id, idempotency_key);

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

      CREATE TABLE IF NOT EXISTS rev4_tool_receipts (
        jti TEXT PRIMARY KEY,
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
    `);
  }
}
