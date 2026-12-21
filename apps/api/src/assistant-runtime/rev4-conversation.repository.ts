import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { Rev4CoreEventSchema, type Rev4CoreEvent } from "@secretary/contracts";
import { LocalDatabase } from "../local-data/database.js";
import { PersonalMemoryRepository } from "../local-data/personal-memory.repository.js";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_RUN_EVENT_BYTES = 2 * 1024 * 1024;
const RUN_ARTIFACT_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export interface ConversationSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationMessage {
  id: string;
  conversationId: string;
  runId: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
}

export interface Rev4RunRecord {
  id: string;
  requestId: string;
  conversationId: string;
  ownerId: string;
  deviceId: string;
  userMessageId: string;
  idempotencyKey: string;
  inputHash: string;
  state: "accepted" | "running" | "completed" | "failed" | "cancelled";
  epoch: number;
  deadlineAt: string;
  errorCode: string | null;
  createdAt: string;
  updatedAt: string;
  terminalAt: string | null;
}

interface RunStartInput {
  ownerId: string;
  deviceId: string;
  conversationId: string;
  idempotencyKey: string;
  inputHash: string;
  text: string;
}

interface RunStartResult {
  run: Rev4RunRecord;
  created: boolean;
}

interface RawRun {
  id: string;
  request_id: string;
  conversation_id: string;
  owner_id: string;
  device_id: string;
  user_message_id: string;
  idempotency_key: string;
  input_hash: string;
  state: Rev4RunRecord["state"];
  epoch: number;
  deadline_at: string;
  error_code: string | null;
  created_at: string;
  updated_at: string;
  terminal_at: string | null;
}

@Injectable()
export class Rev4ConversationRepository {
  constructor(
    @Inject(LocalDatabase) private readonly localDatabase: LocalDatabase,
    @Inject(PersonalMemoryRepository)
    @Optional()
    private readonly memories: PersonalMemoryRepository | undefined,
  ) {}

  private get db() {
    return this.localDatabase.db;
  }

  createConversation(ownerId: string): ConversationSummary {
    this.assertUuid(ownerId, "ownerId");
    const id = randomUUID();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO rev4_conversations(id, owner_id, title, created_at, updated_at, deleted_at)
         VALUES (?, ?, '', ?, ?, NULL)`,
      )
      .run(id, ownerId, now, now);
    return { id, title: "", createdAt: now, updatedAt: now };
  }

  listConversations(ownerId: string): ConversationSummary[] {
    const rows = this.db
      .prepare(
        `SELECT id, title, created_at, updated_at FROM rev4_conversations
         WHERE owner_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC, id LIMIT 100`,
      )
      .all(ownerId) as Array<{
      id: string;
      title: string;
      created_at: string;
      updated_at: string;
    }>;
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  }

  hasConversation(ownerId: string, conversationId: string): boolean {
    this.assertUuid(ownerId, "ownerId");
    this.assertUuid(conversationId, "conversationId");
    return Boolean(
      this.db
        .prepare(
          "SELECT 1 FROM rev4_conversations WHERE id = ? AND owner_id = ?",
        )
        .get(conversationId, ownerId),
    );
  }

  beginDeleteConversation(ownerId: string, conversationId: string): string[] {
    this.assertUuid(ownerId, "ownerId");
    this.assertUuid(conversationId, "conversationId");
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      const conversation = this.db
        .prepare(
          `SELECT id, deleted_at FROM rev4_conversations
           WHERE id = ? AND owner_id = ?`,
        )
        .get(conversationId, ownerId) as
        { id: string; deleted_at: string | null } | undefined;
      if (!conversation) throw new NotFoundException("Conversation not found.");

      const now = new Date().toISOString();
      this.db
        .prepare(
          `UPDATE rev4_conversations SET deleted_at = COALESCE(deleted_at, ?), updated_at = ?
           WHERE id = ? AND owner_id = ?`,
        )
        .run(now, now, conversationId, ownerId);
      const activeRuns = this.db
        .prepare(
          `SELECT id, epoch, state FROM rev4_runs
           WHERE conversation_id = ? AND owner_id = ?
             AND state IN ('accepted', 'running')`,
        )
        .all(conversationId, ownerId) as Array<{
        id: string;
        epoch: number;
        state: Rev4RunRecord["state"];
      }>;
      for (const run of activeRuns) {
        const events = this.db
          .prepare(
            "SELECT seq, event_json FROM rev4_run_events WHERE run_id = ? ORDER BY seq",
          )
          .all(run.id) as Array<{ seq: number; event_json: string }>;
        const hasAccepted = events.some((row) => {
          const event = JSON.parse(row.event_json) as Rev4CoreEvent;
          return event.type === "run.state" && event.data.state === "accepted";
        });
        let seq = (events.at(-1)?.seq ?? 0) + 1;
        if (!hasAccepted) {
          this.insertRunStateEvent(run.id, run.epoch, seq, "accepted", now);
          seq += 1;
        }
        this.insertRunStateEvent(run.id, run.epoch, seq, "cancelled", now);
        this.db
          .prepare(
            `UPDATE rev4_runs SET state = 'cancelled', updated_at = ?, terminal_at = ?
             WHERE id = ? AND owner_id = ? AND state IN ('accepted', 'running')`,
          )
          .run(now, now, run.id, ownerId);
      }
      this.db.exec("COMMIT;");
      return activeRuns.map((run) => run.id);
    } catch (error) {
      try {
        this.db.exec("ROLLBACK;");
      } catch {
        // Preserve the original transaction error.
      }
      throw error;
    }
  }

  purgeDeletedConversation(ownerId: string, conversationId: string): number {
    this.assertUuid(ownerId, "ownerId");
    this.assertUuid(conversationId, "conversationId");
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      const conversation = this.db
        .prepare(
          `SELECT id, deleted_at FROM rev4_conversations
           WHERE id = ? AND owner_id = ?`,
        )
        .get(conversationId, ownerId) as
        { id: string; deleted_at: string | null } | undefined;
      if (!conversation) throw new NotFoundException("Conversation not found.");
      if (!conversation.deleted_at) {
        throw new ConflictException("Conversation deletion was not started.");
      }
      const active = this.db
        .prepare(
          `SELECT id FROM rev4_runs WHERE conversation_id = ? AND owner_id = ?
           AND state IN ('accepted', 'running') LIMIT 1`,
        )
        .get(conversationId, ownerId);
      if (active) {
        throw new ConflictException("Conversation still has an active run.");
      }

      const deletedMemories =
        this.memories?.deleteBySourceConversationInTransaction(
          ownerId,
          conversationId,
        ) ?? 0;
      this.db
        .prepare(
          `DELETE FROM rev4_tool_receipts
           WHERE run_id IN (
             SELECT id FROM rev4_runs WHERE conversation_id = ? AND owner_id = ?
           )`,
        )
        .run(conversationId, ownerId);
      this.db
        .prepare(
          "DELETE FROM rev4_write_confirmations WHERE conversation_id = ? AND owner_id = ?",
        )
        .run(conversationId, ownerId);
      this.db
        .prepare(
          "DELETE FROM rev4_messages WHERE conversation_id = ? AND owner_id = ?",
        )
        .run(conversationId, ownerId);
      this.db
        .prepare(
          "DELETE FROM rev4_runs WHERE conversation_id = ? AND owner_id = ?",
        )
        .run(conversationId, ownerId);
      this.db
        .prepare("DELETE FROM rev4_conversations WHERE id = ? AND owner_id = ?")
        .run(conversationId, ownerId);
      this.db.exec("COMMIT;");
      return deletedMemories;
    } catch (error) {
      try {
        this.db.exec("ROLLBACK;");
      } catch {
        // Preserve the original transaction error.
      }
      throw error;
    }
  }

  listMessages(ownerId: string, conversationId: string): ConversationMessage[] {
    this.assertConversationOwner(ownerId, conversationId);
    const rows = this.db
      .prepare(
        `SELECT id, conversation_id, run_id, role, content, created_at
         FROM rev4_messages WHERE owner_id = ? AND conversation_id = ?
         ORDER BY created_at, id LIMIT 200`,
      )
      .all(ownerId, conversationId) as Array<{
      id: string;
      conversation_id: string;
      run_id: string;
      role: "user" | "assistant";
      content: string;
      created_at: string;
    }>;
    return rows.map((row) => ({
      id: row.id,
      conversationId: row.conversation_id,
      runId: row.run_id,
      role: row.role,
      content: row.content,
      createdAt: row.created_at,
    }));
  }

  getActiveRun(ownerId: string, conversationId: string) {
    this.assertConversationOwner(ownerId, conversationId);
    const row = this.db
      .prepare(
        `SELECT r.id AS run_id, r.state,
                COALESCE(MAX(e.seq), 0) AS last_event_sequence
         FROM rev4_runs r
         JOIN rev4_conversations c
           ON c.id = r.conversation_id AND c.owner_id = r.owner_id
         LEFT JOIN rev4_run_events e ON e.run_id = r.id
         WHERE r.owner_id = ? AND r.conversation_id = ?
           AND c.deleted_at IS NULL AND r.state IN ('accepted', 'running')
         GROUP BY r.id
         ORDER BY r.created_at DESC, r.id DESC
         LIMIT 1`,
      )
      .get(ownerId, conversationId) as
      | {
          run_id: string;
          state: "accepted" | "running";
          last_event_sequence: number;
        }
      | undefined;
    if (!row) return null;
    return {
      runId: row.run_id,
      state: row.state,
      lastEventSequence: row.last_event_sequence,
    };
  }

  getCompletedAssistantMessage(
    ownerId: string,
    conversationId: string,
    messageId: string,
  ): Pick<ConversationMessage, "id" | "content"> {
    this.assertConversationOwner(ownerId, conversationId);
    const row = this.db
      .prepare(
        `SELECT m.id, m.content
         FROM rev4_messages m
         JOIN rev4_runs r ON r.id = m.run_id AND r.owner_id = m.owner_id
         JOIN rev4_conversations c ON c.id = m.conversation_id AND c.owner_id = m.owner_id
         WHERE m.id = ? AND m.owner_id = ? AND m.conversation_id = ?
           AND m.role = 'assistant' AND r.state = 'completed' AND c.deleted_at IS NULL
         LIMIT 1`,
      )
      .get(messageId, ownerId, conversationId) as
      { id: string; content: string } | undefined;
    if (!row)
      throw new NotFoundException("Completed assistant message not found.");
    return row;
  }

  createRun(input: RunStartInput): RunStartResult {
    this.assertUuid(input.ownerId, "ownerId");
    this.assertUuid(input.deviceId, "deviceId");
    this.assertUuid(input.conversationId, "conversationId");
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      const conversation = this.db
        .prepare(
          `SELECT id FROM rev4_conversations
           WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`,
        )
        .get(input.conversationId, input.ownerId);
      if (!conversation) throw new NotFoundException("Conversation not found.");

      const existing = this.db
        .prepare(
          `SELECT * FROM rev4_runs
           WHERE owner_id = ? AND conversation_id = ? AND idempotency_key = ?`,
        )
        .get(input.ownerId, input.conversationId, input.idempotencyKey) as
        RawRun | undefined;
      if (existing) {
        if (existing.input_hash !== input.inputHash) {
          throw new ConflictException(
            "Idempotency key was already used with different input.",
          );
        }
        this.db.exec("COMMIT;");
        return { run: this.mapRun(existing), created: false };
      }

      const active = this.db
        .prepare(
          `SELECT id FROM rev4_runs WHERE owner_id = ? AND conversation_id = ?
           AND state IN ('accepted', 'running') LIMIT 1`,
        )
        .get(input.ownerId, input.conversationId);
      if (active) {
        throw new ConflictException(
          "This conversation already has an active run.",
        );
      }

      const now = new Date().toISOString();
      const runId = randomUUID();
      const requestId = randomUUID();
      const messageId = randomUUID();
      const deadlineAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
      this.db
        .prepare(
          `INSERT INTO rev4_runs
            (id, request_id, conversation_id, owner_id, device_id, user_message_id,
             idempotency_key, input_hash, state, epoch, deadline_at, error_code,
             created_at, updated_at, terminal_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'accepted', 1, ?, NULL, ?, ?, NULL)`,
        )
        .run(
          runId,
          requestId,
          input.conversationId,
          input.ownerId,
          input.deviceId,
          messageId,
          input.idempotencyKey,
          input.inputHash,
          deadlineAt,
          now,
          now,
        );
      this.db
        .prepare(
          `INSERT INTO rev4_messages
            (id, conversation_id, owner_id, run_id, role, content, created_at)
           VALUES (?, ?, ?, ?, 'user', ?, ?)`,
        )
        .run(
          messageId,
          input.conversationId,
          input.ownerId,
          runId,
          input.text,
          now,
        );
      this.db
        .prepare(
          `UPDATE rev4_conversations SET updated_at = ?,
             title = CASE WHEN title = '' THEN ? ELSE title END
           WHERE id = ? AND owner_id = ?`,
        )
        .run(
          now,
          input.text.trim().slice(0, 80),
          input.conversationId,
          input.ownerId,
        );
      const raw = this.db
        .prepare("SELECT * FROM rev4_runs WHERE id = ?")
        .get(runId) as unknown as RawRun;
      this.db.exec("COMMIT;");
      return { run: this.mapRun(raw), created: true };
    } catch (error) {
      try {
        this.db.exec("ROLLBACK;");
      } catch {
        // Preserve the original error.
      }
      throw error;
    }
  }

  getRun(ownerId: string, runId: string): Rev4RunRecord {
    const row = this.db
      .prepare("SELECT * FROM rev4_runs WHERE id = ? AND owner_id = ?")
      .get(runId, ownerId) as RawRun | undefined;
    if (!row) throw new NotFoundException("Run not found.");
    return this.mapRun(row);
  }

  listEvents(
    ownerId: string,
    runId: string,
    afterSequence: number,
    limit = 512,
  ): Array<{ sequence: number; event: Rev4CoreEvent }> {
    this.getRun(ownerId, runId);
    const boundedLimit = Number.isSafeInteger(limit)
      ? Math.max(1, Math.min(512, limit))
      : 512;
    const rows = this.db
      .prepare(
        `SELECT e.seq, e.event_json, e.created_at FROM rev4_run_events e
         JOIN rev4_runs r ON r.id = e.run_id
         WHERE e.run_id = ? AND r.owner_id = ? AND e.seq > ?
         ORDER BY e.seq LIMIT ?`,
      )
      .all(runId, ownerId, afterSequence, boundedLimit) as Array<{
      seq: number;
      event_json: string;
      created_at: string;
    }>;
    return rows.map((row) => {
      const eventValue = JSON.parse(row.event_json) as Record<string, unknown>;
      if (typeof eventValue.timestamp !== "string") {
        eventValue.timestamp = row.created_at;
      }
      return {
        sequence: row.seq,
        event: Rev4CoreEventSchema.parse(eventValue),
      };
    });
  }

  /** Purges aged artifacts from terminal runs without deleting conversation content. */
  purgeExpiredRunArtifacts(referenceNow = new Date()): {
    runEvents: number;
    toolReceipts: number;
  } {
    if (!Number.isFinite(referenceNow.getTime())) {
      throw new Error("Invalid retention reference time.");
    }
    const cutoff = new Date(
      referenceNow.getTime() - RUN_ARTIFACT_RETENTION_MS,
    ).toISOString();
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      const runEvents = this.db
        .prepare(
          `DELETE FROM rev4_run_events
           WHERE created_at <= ? AND run_id IN (
             SELECT id FROM rev4_runs
             WHERE state IN ('completed', 'failed', 'cancelled')
           )`,
        )
        .run(cutoff).changes;
      const toolReceipts = this.db
        .prepare(
          `DELETE FROM rev4_tool_receipts
           WHERE created_at <= ? AND (
             run_id IS NULL OR
             NOT EXISTS (SELECT 1 FROM rev4_runs r WHERE r.id = run_id) OR
             run_id IN (
               SELECT id FROM rev4_runs
               WHERE state IN ('completed', 'failed', 'cancelled')
             )
           )`,
        )
        .run(cutoff).changes;
      this.db.exec("COMMIT;");
      return { runEvents, toolReceipts };
    } catch (error) {
      try {
        this.db.exec("ROLLBACK;");
      } catch {
        // Preserve the original retention error.
      }
      throw error;
    }
  }

  history(
    ownerId: string,
    conversationId: string,
    currentMessageId: string,
  ): Array<{ id: string; role: "user" | "assistant"; text: string }> {
    this.assertConversationOwner(ownerId, conversationId);
    const rows = this.db
      .prepare(
        `SELECT id, role, content FROM rev4_messages
         WHERE owner_id = ? AND conversation_id = ? AND id <> ?
         ORDER BY created_at DESC, id DESC LIMIT 20`,
      )
      .all(ownerId, conversationId, currentMessageId) as Array<{
      id: string;
      role: "user" | "assistant";
      content: string;
    }>;
    return rows.reverse().map((row) => ({
      id: row.id,
      role: row.role,
      text: row.content,
    }));
  }

  appendEvent(runId: string, value: unknown): boolean {
    const hasExplicitTimestamp =
      value !== null &&
      typeof value === "object" &&
      typeof (value as { timestamp?: unknown }).timestamp === "string";
    const event = Rev4CoreEventSchema.parse(value);
    if (event.runId !== runId) throw new Error("Event run ID does not match.");
    const eventJson = JSON.stringify(event);
    const eventBytes = Buffer.byteLength(eventJson, "utf8");
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      const run = this.db
        .prepare(
          "SELECT state, conversation_id, owner_id FROM rev4_runs WHERE id = ?",
        )
        .get(runId) as
        | {
            state: Rev4RunRecord["state"];
            conversation_id: string;
            owner_id: string;
          }
        | undefined;
      if (!run) throw new NotFoundException("Run not found.");
      if (["completed", "failed", "cancelled"].includes(run.state)) {
        this.db.exec("COMMIT;");
        return false;
      }
      const existing = this.db
        .prepare(
          "SELECT event_json FROM rev4_run_events WHERE run_id = ? AND seq = ?",
        )
        .get(runId, event.seq) as { event_json: string } | undefined;
      if (existing) {
        if (!hasExplicitTimestamp) {
          const existingEvent = JSON.parse(existing.event_json) as {
            timestamp?: unknown;
          };
          if (typeof existingEvent.timestamp === "string") {
            event.timestamp = existingEvent.timestamp;
          }
        }
        if (existing.event_json !== JSON.stringify(event)) {
          throw new ConflictException(
            "Run event sequence was reused with different data.",
          );
        }
        this.db.exec("COMMIT;");
        return false;
      }

      const total = this.db
        .prepare(
          "SELECT COALESCE(SUM(event_bytes), 0) AS size FROM rev4_run_events WHERE run_id = ?",
        )
        .get(runId) as { size: number };
      if (total.size + eventBytes > MAX_RUN_EVENT_BYTES) {
        throw new Error("Run event journal exceeded its 2 MiB limit.");
      }
      this.db
        .prepare(
          `INSERT INTO rev4_run_events(run_id, seq, event_json, event_bytes, created_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(runId, event.seq, eventJson, eventBytes, event.timestamp);

      if (event.type === "text.final") {
        this.db
          .prepare(
            `INSERT OR IGNORE INTO rev4_messages
              (id, conversation_id, owner_id, run_id, role, content, created_at)
             VALUES (?, ?, ?, ?, 'assistant', ?, ?)`,
          )
          .run(
            randomUUID(),
            run.conversation_id,
            run.owner_id,
            runId,
            event.data.text,
            event.timestamp,
          );
      }

      let nextState = run.state;
      let terminalAt: string | null = null;
      let errorCode: string | null = null;
      if (event.type === "run.state") {
        nextState = event.data.state;
        if (["completed", "failed", "cancelled"].includes(nextState)) {
          terminalAt = event.timestamp;
        }
      } else if (event.type === "run.error") {
        errorCode = event.data.code;
      }
      this.db
        .prepare(
          `UPDATE rev4_runs SET state = ?, updated_at = ?, terminal_at = COALESCE(?, terminal_at),
             error_code = COALESCE(?, error_code)
           WHERE id = ?`,
        )
        .run(nextState, event.timestamp, terminalAt, errorCode, runId);
      if (event.type === "text.final" || event.type === "run.state") {
        this.db
          .prepare("UPDATE rev4_conversations SET updated_at = ? WHERE id = ?")
          .run(event.timestamp, run.conversation_id);
      }
      this.db.exec("COMMIT;");
      return true;
    } catch (error) {
      try {
        this.db.exec("ROLLBACK;");
      } catch {
        // Preserve the original transaction error.
      }
      throw error;
    }
  }

  failRun(runId: string, code = "MODEL_UNAVAILABLE"): void {
    const safeCode = code;
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      const run = this.db
        .prepare(
          "SELECT state, epoch, user_message_id FROM rev4_runs WHERE id = ?",
        )
        .get(runId) as
        | {
            state: Rev4RunRecord["state"];
            epoch: number;
            user_message_id: string;
          }
        | undefined;
      if (!run || ["completed", "failed", "cancelled"].includes(run.state)) {
        this.db.exec("COMMIT;");
        return;
      }

      const stored = this.db
        .prepare(
          "SELECT seq, event_json FROM rev4_run_events WHERE run_id = ? ORDER BY seq",
        )
        .all(runId) as Array<{ seq: number; event_json: string }>;
      let sequence = stored.length ? stored[stored.length - 1].seq + 1 : 1;
      const events = stored.map(
        (row) => JSON.parse(row.event_json) as Rev4CoreEvent,
      );
      const hasAccepted = events.some(
        (event) =>
          event.type === "run.state" && event.data.state === "accepted",
      );
      const hasRunning = events.some(
        (event) => event.type === "run.state" && event.data.state === "running",
      );
      const hasFinal = events.some((event) => event.type === "text.final");
      const hasResponseCompleted = events.some(
        (event) => event.type === "response.completed",
      );
      const existingError = events.find((event) => event.type === "run.error");
      const terminalAt = new Date().toISOString();
      const add = (event: unknown): void => {
        const parsed = Rev4CoreEventSchema.parse(event);
        const json = JSON.stringify(parsed);
        this.db
          .prepare(
            `INSERT INTO rev4_run_events(run_id, seq, event_json, event_bytes, created_at)
             VALUES (?, ?, ?, ?, ?)`,
          )
          .run(runId, parsed.seq, json, Buffer.byteLength(json), terminalAt);
        sequence += 1;
      };
      if (!hasAccepted) {
        add({
          contractVersion: "r4-ipc/0.2",
          runId,
          epoch: run.epoch,
          seq: sequence,
          timestamp: terminalAt,
          type: "run.state",
          data: { state: "accepted" },
        });
      }
      if (!hasRunning) {
        add({
          contractVersion: "r4-ipc/0.2",
          runId,
          epoch: run.epoch,
          seq: sequence,
          timestamp: terminalAt,
          type: "run.state",
          data: { state: "running" },
        });
      }
      if (hasFinal || hasResponseCompleted) {
        if (!hasResponseCompleted) {
          add({
            contractVersion: "r4-ipc/0.2",
            runId,
            epoch: run.epoch,
            seq: sequence,
            timestamp: terminalAt,
            type: "response.completed",
            data: { messageId: run.user_message_id },
          });
        }
        add({
          contractVersion: "r4-ipc/0.2",
          runId,
          epoch: run.epoch,
          seq: sequence,
          timestamp: terminalAt,
          type: "run.state",
          data: { state: "completed" },
        });
        this.db
          .prepare(
            `UPDATE rev4_runs SET state = 'completed', error_code = NULL, updated_at = ?, terminal_at = ?
             WHERE id = ? AND state IN ('accepted', 'running')`,
          )
          .run(terminalAt, terminalAt, runId);
      } else {
        if (!existingError) {
          add({
            contractVersion: "r4-ipc/0.2",
            runId,
            epoch: run.epoch,
            seq: sequence,
            timestamp: terminalAt,
            type: "run.error",
            data: { code: safeCode, retryable: false },
          });
        }
        add({
          contractVersion: "r4-ipc/0.2",
          runId,
          epoch: run.epoch,
          seq: sequence,
          timestamp: terminalAt,
          type: "run.state",
          data: { state: "failed" },
        });
        const storedErrorCode =
          existingError?.type === "run.error"
            ? existingError.data.code
            : safeCode;
        this.db
          .prepare(
            `UPDATE rev4_runs SET state = 'failed', error_code = ?, updated_at = ?, terminal_at = ?
             WHERE id = ? AND state IN ('accepted', 'running')`,
          )
          .run(storedErrorCode, terminalAt, terminalAt, runId);
      }
      this.db.exec("COMMIT;");
    } catch (error) {
      try {
        this.db.exec("ROLLBACK;");
      } catch {
        // Preserve the original transaction error.
      }
      throw error;
    }
  }

  /** Fails or completes runs left active when the single local API process stopped. */
  recoverInterruptedRuns(): { failed: number; completed: number } {
    const activeRuns = this.db
      .prepare(
        `SELECT id FROM rev4_runs WHERE state IN ('accepted', 'running') ORDER BY created_at`,
      )
      .all() as Array<{ id: string }>;
    let failed = 0;
    let completed = 0;
    for (const run of activeRuns) {
      this.failRun(run.id, "RUN_INTERRUPTED");
      const current = this.db
        .prepare("SELECT state FROM rev4_runs WHERE id = ?")
        .get(run.id) as { state: Rev4RunRecord["state"] } | undefined;
      if (current?.state === "failed") failed += 1;
      if (current?.state === "completed") completed += 1;
    }
    return { failed, completed };
  }

  cancelRun(ownerId: string, runId: string): boolean {
    const current = this.getRun(ownerId, runId);
    if (["completed", "failed", "cancelled"].includes(current.state))
      return false;
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      const terminalAt = new Date().toISOString();
      const max = this.db
        .prepare(
          "SELECT COALESCE(MAX(seq), 0) AS seq FROM rev4_run_events WHERE run_id = ?",
        )
        .get(runId) as { seq: number };
      const events = this.db
        .prepare("SELECT event_json FROM rev4_run_events WHERE run_id = ?")
        .all(runId) as Array<{ event_json: string }>;
      const hasAccepted = events.some((row) => {
        const event = JSON.parse(row.event_json) as Rev4CoreEvent;
        return event.type === "run.state" && event.data.state === "accepted";
      });
      let sequence = max.seq + 1;
      const add = (event: unknown): void => {
        const parsed = Rev4CoreEventSchema.parse(event);
        const json = JSON.stringify(parsed);
        this.db
          .prepare(
            `INSERT INTO rev4_run_events(run_id, seq, event_json, event_bytes, created_at)
             VALUES (?, ?, ?, ?, ?)`,
          )
          .run(runId, parsed.seq, json, Buffer.byteLength(json), terminalAt);
        sequence += 1;
      };
      if (!hasAccepted) {
        add({
          contractVersion: "r4-ipc/0.2",
          runId,
          epoch: current.epoch,
          seq: sequence,
          timestamp: terminalAt,
          type: "run.state",
          data: { state: "accepted" },
        });
      }
      add({
        contractVersion: "r4-ipc/0.2",
        runId,
        epoch: current.epoch,
        seq: sequence,
        timestamp: terminalAt,
        type: "run.state",
        data: { state: "cancelled" },
      });
      const updated = this.db
        .prepare(
          `UPDATE rev4_runs SET state = 'cancelled', updated_at = ?, terminal_at = ?
           WHERE id = ? AND owner_id = ? AND state IN ('accepted', 'running')`,
        )
        .run(terminalAt, terminalAt, runId, ownerId);
      this.db.exec("COMMIT;");
      return updated.changes === 1;
    } catch (error) {
      try {
        this.db.exec("ROLLBACK;");
      } catch {
        // Preserve the original transaction error.
      }
      throw error;
    }
  }

  isSessionActive(
    sessionId: string,
    ownerId: string,
    deviceId: string,
  ): boolean {
    if (
      !UUID_REGEX.test(sessionId) ||
      !UUID_REGEX.test(ownerId) ||
      !UUID_REGEX.test(deviceId)
    ) {
      return false;
    }
    try {
      const row = this.db
        .prepare(
          `SELECT 1 FROM rev4_device_sessions
           WHERE session_id = ? AND owner_id = ? AND device_id = ?
             AND refresh_expires_at > ? AND revoked_at IS NULL`,
        )
        .get(sessionId, ownerId, deviceId, new Date().toISOString());
      return Boolean(row);
    } catch {
      return false;
    }
  }

  private assertConversationOwner(
    ownerId: string,
    conversationId: string,
  ): void {
    const row = this.db
      .prepare(
        `SELECT id FROM rev4_conversations
         WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`,
      )
      .get(conversationId, ownerId);
    if (!row) throw new NotFoundException("Conversation not found.");
  }

  private insertRunStateEvent(
    runId: string,
    epoch: number,
    seq: number,
    state: "accepted" | "cancelled",
    createdAt: string,
  ): void {
    const event = Rev4CoreEventSchema.parse({
      contractVersion: "r4-ipc/0.2",
      runId,
      epoch,
      seq,
      timestamp: createdAt,
      type: "run.state",
      data: { state },
    });
    const eventJson = JSON.stringify(event);
    this.db
      .prepare(
        `INSERT INTO rev4_run_events(run_id, seq, event_json, event_bytes, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(runId, seq, eventJson, Buffer.byteLength(eventJson), createdAt);
  }

  private assertUuid(value: string, field: string): void {
    if (!UUID_REGEX.test(value))
      throw new ConflictException(`${field} must be a UUID.`);
  }

  private mapRun(row: RawRun): Rev4RunRecord {
    return {
      id: row.id,
      requestId: row.request_id,
      conversationId: row.conversation_id,
      ownerId: row.owner_id,
      deviceId: row.device_id,
      userMessageId: row.user_message_id,
      idempotencyKey: row.idempotency_key,
      inputHash: row.input_hash,
      state: row.state,
      epoch: row.epoch,
      deadlineAt: row.deadline_at,
      errorCode: row.error_code,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      terminalAt: row.terminal_at,
    };
  }
}
