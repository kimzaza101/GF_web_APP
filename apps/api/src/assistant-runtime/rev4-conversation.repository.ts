import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { Rev4CoreEventSchema, type Rev4CoreEvent } from "@secretary/contracts";
import { PostgresDatabase } from "../local-data/postgres-database.js";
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
    @Optional() private readonly database: PostgresDatabase | undefined,
    @Inject(PersonalMemoryRepository)
    @Optional()
    private readonly memories: PersonalMemoryRepository | undefined,
  ) {}

  private get db(): PostgresDatabase {
    return this.database ?? PostgresDatabase.getInstance();
  }

  // One write lock for conversation/run state, as SQLite's BEGIN IMMEDIATE gave.
  private async lockWrites(): Promise<void> {
    await this.db.run(
      "SELECT pg_advisory_xact_lock(hashtext('rev4-conversation'))",
    );
  }

  async createConversation(ownerId: string): Promise<ConversationSummary> {
    this.assertUuid(ownerId, "ownerId");
    const id = randomUUID();
    const now = new Date().toISOString();
    await this.db.run(
      `INSERT INTO rev4_conversations(id, owner_id, title, created_at, updated_at, deleted_at)
         VALUES (?, ?, '', ?, ?, NULL)`,
      [id, ownerId, now, now],
    );
    return { id, title: "", createdAt: now, updatedAt: now };
  }

  async listConversations(ownerId: string): Promise<ConversationSummary[]> {
    const rows = (await this.db.all(
      `SELECT id, title, created_at, updated_at FROM rev4_conversations
         WHERE owner_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC, id LIMIT 100`,
      [ownerId],
    )) as Array<{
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

  async beginDeleteConversation(
    ownerId: string,
    conversationId: string,
  ): Promise<string[]> {
    this.assertUuid(ownerId, "ownerId");
    this.assertUuid(conversationId, "conversationId");
    return this.db.transaction(async () => {
      await this.lockWrites();
      const conversation = (await this.db.get(
        `SELECT id, deleted_at FROM rev4_conversations
           WHERE id = ? AND owner_id = ?`,
        [conversationId, ownerId],
      )) as { id: string; deleted_at: string | null } | undefined;
      if (!conversation) throw new NotFoundException("Conversation not found.");

      const now = new Date().toISOString();
      await this.db.run(
        `UPDATE rev4_conversations SET deleted_at = COALESCE(deleted_at, ?), updated_at = ?
           WHERE id = ? AND owner_id = ?`,
        [now, now, conversationId, ownerId],
      );
      const activeRuns = (await this.db.all(
        `SELECT id, epoch, state FROM rev4_runs
           WHERE conversation_id = ? AND owner_id = ?
             AND state IN ('accepted', 'running')`,
        [conversationId, ownerId],
      )) as Array<{
        id: string;
        epoch: number;
        state: Rev4RunRecord["state"];
      }>;
      for (const run of activeRuns) {
        const events = (await this.db.all(
          "SELECT seq, event_json FROM rev4_run_events WHERE run_id = ? ORDER BY seq",
          [run.id],
        )) as Array<{ seq: number; event_json: string }>;
        const hasAccepted = events.some((row) => {
          const event = JSON.parse(row.event_json) as Rev4CoreEvent;
          return event.type === "run.state" && event.data.state === "accepted";
        });
        let seq = (events.at(-1)?.seq ?? 0) + 1;
        if (!hasAccepted) {
          await this.insertRunStateEvent(
            run.id,
            run.epoch,
            seq,
            "accepted",
            now,
          );
          seq += 1;
        }
        await this.insertRunStateEvent(
          run.id,
          run.epoch,
          seq,
          "cancelled",
          now,
        );
        await this.db.run(
          `UPDATE rev4_runs SET state = 'cancelled', updated_at = ?, terminal_at = ?
             WHERE id = ? AND owner_id = ? AND state IN ('accepted', 'running')`,
          [now, now, run.id, ownerId],
        );
      }
      return activeRuns.map((run) => run.id);
    });
  }

  async purgeDeletedConversation(
    ownerId: string,
    conversationId: string,
  ): Promise<number> {
    this.assertUuid(ownerId, "ownerId");
    this.assertUuid(conversationId, "conversationId");
    return this.db.transaction(async () => {
      await this.lockWrites();
      const conversation = (await this.db.get(
        `SELECT id, deleted_at FROM rev4_conversations
           WHERE id = ? AND owner_id = ?`,
        [conversationId, ownerId],
      )) as { id: string; deleted_at: string | null } | undefined;
      if (!conversation) throw new NotFoundException("Conversation not found.");
      if (!conversation.deleted_at) {
        throw new ConflictException("Conversation deletion was not started.");
      }
      const active = await this.db.get(
        `SELECT id FROM rev4_runs WHERE conversation_id = ? AND owner_id = ?
           AND state IN ('accepted', 'running') LIMIT 1`,
        [conversationId, ownerId],
      );
      if (active) {
        throw new ConflictException("Conversation still has an active run.");
      }

      const deletedMemories =
        (await this.memories?.deleteBySourceConversationInTransaction(
          ownerId,
          conversationId,
        )) ?? 0;
      await this.db.run(
        `DELETE FROM rev4_tool_receipts
           WHERE run_id IN (
             SELECT id::text FROM rev4_runs WHERE conversation_id = ? AND owner_id = ?
           )`,
        [conversationId, ownerId],
      );
      await this.db.run(
        "DELETE FROM rev4_messages WHERE conversation_id = ? AND owner_id = ?",
        [conversationId, ownerId],
      );
      await this.db.run(
        "DELETE FROM rev4_runs WHERE conversation_id = ? AND owner_id = ?",
        [conversationId, ownerId],
      );
      await this.db.run(
        "DELETE FROM rev4_conversations WHERE id = ? AND owner_id = ?",
        [conversationId, ownerId],
      );
      return deletedMemories;
    });
  }

  async listMessages(
    ownerId: string,
    conversationId: string,
  ): Promise<ConversationMessage[]> {
    await this.assertConversationOwner(ownerId, conversationId);
    const rows = (await this.db.all(
      `SELECT id, conversation_id, run_id, role, content, created_at
         FROM rev4_messages WHERE owner_id = ? AND conversation_id = ?
         ORDER BY created_at, id LIMIT 200`,
      [ownerId, conversationId],
    )) as Array<{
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

  async getCompletedAssistantMessage(
    ownerId: string,
    conversationId: string,
    messageId: string,
  ): Promise<Pick<ConversationMessage, "id" | "content">> {
    await this.assertConversationOwner(ownerId, conversationId);
    const row = (await this.db.get(
      `SELECT m.id, m.content
         FROM rev4_messages m
         JOIN rev4_runs r ON r.id = m.run_id AND r.owner_id = m.owner_id
         JOIN rev4_conversations c ON c.id = m.conversation_id AND c.owner_id = m.owner_id
         WHERE m.id = ? AND m.owner_id = ? AND m.conversation_id = ?
           AND m.role = 'assistant' AND r.state = 'completed' AND c.deleted_at IS NULL
         LIMIT 1`,
      [messageId, ownerId, conversationId],
    )) as { id: string; content: string } | undefined;
    if (!row)
      throw new NotFoundException("Completed assistant message not found.");
    return row;
  }

  async createRun(input: RunStartInput): Promise<RunStartResult> {
    this.assertUuid(input.ownerId, "ownerId");
    this.assertUuid(input.deviceId, "deviceId");
    this.assertUuid(input.conversationId, "conversationId");
    return this.db.transaction(async () => {
      await this.lockWrites();
      const conversation = await this.db.get(
        `SELECT id FROM rev4_conversations
           WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`,
        [input.conversationId, input.ownerId],
      );
      if (!conversation) throw new NotFoundException("Conversation not found.");

      const existing = (await this.db.get(
        `SELECT * FROM rev4_runs
           WHERE owner_id = ? AND conversation_id = ? AND idempotency_key = ?`,
        [input.ownerId, input.conversationId, input.idempotencyKey],
      )) as RawRun | undefined;
      if (existing) {
        if (existing.input_hash !== input.inputHash) {
          throw new ConflictException(
            "Idempotency key was already used with different input.",
          );
        }
        return { run: this.mapRun(existing), created: false };
      }

      const active = await this.db.get(
        `SELECT id FROM rev4_runs WHERE owner_id = ? AND conversation_id = ?
           AND state IN ('accepted', 'running') LIMIT 1`,
        [input.ownerId, input.conversationId],
      );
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
      await this.db.run(
        `INSERT INTO rev4_runs
            (id, request_id, conversation_id, owner_id, device_id, user_message_id,
             idempotency_key, input_hash, state, epoch, deadline_at, error_code,
             created_at, updated_at, terminal_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'accepted', 1, ?, NULL, ?, ?, NULL)`,
        [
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
        ],
      );
      await this.db.run(
        `INSERT INTO rev4_messages
            (id, conversation_id, owner_id, run_id, role, content, created_at)
           VALUES (?, ?, ?, ?, 'user', ?, ?)`,
        [
          messageId,
          input.conversationId,
          input.ownerId,
          runId,
          input.text,
          now,
        ],
      );
      await this.db.run(
        `UPDATE rev4_conversations SET updated_at = ?,
             title = CASE WHEN title = '' THEN ? ELSE title END
           WHERE id = ? AND owner_id = ?`,
        [
          now,
          input.text.trim().slice(0, 80),
          input.conversationId,
          input.ownerId,
        ],
      );
      const raw = (await this.db.get("SELECT * FROM rev4_runs WHERE id = ?", [
        runId,
      ])) as unknown as RawRun;
      return { run: this.mapRun(raw), created: true };
    });
  }

  async getRun(ownerId: string, runId: string): Promise<Rev4RunRecord> {
    const row = (await this.db.get(
      "SELECT * FROM rev4_runs WHERE id = ? AND owner_id = ?",
      [runId, ownerId],
    )) as RawRun | undefined;
    if (!row) throw new NotFoundException("Run not found.");
    return this.mapRun(row);
  }

  async listEvents(
    ownerId: string,
    runId: string,
    afterSequence: number,
  ): Promise<Array<{ sequence: number; event: Rev4CoreEvent }>> {
    await this.getRun(ownerId, runId);
    const rows = (await this.db.all(
      `SELECT e.seq, e.event_json, e.created_at FROM rev4_run_events e
         JOIN rev4_runs r ON r.id = e.run_id
         WHERE e.run_id = ? AND r.owner_id = ? AND e.seq > ?
         ORDER BY e.seq LIMIT 512`,
      [runId, ownerId, afterSequence],
    )) as Array<{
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
  async purgeExpiredRunArtifacts(referenceNow = new Date()): Promise<{
    runEvents: number;
    toolReceipts: number;
  }> {
    if (!Number.isFinite(referenceNow.getTime())) {
      throw new Error("Invalid retention reference time.");
    }
    const cutoff = new Date(
      referenceNow.getTime() - RUN_ARTIFACT_RETENTION_MS,
    ).toISOString();
    return this.db.transaction(async () => {
      await this.lockWrites();
      const runEvents = await this.db.run(
        `DELETE FROM rev4_run_events
           WHERE created_at <= ? AND run_id IN (
             SELECT id FROM rev4_runs
             WHERE state IN ('completed', 'failed', 'cancelled')
           )`,
        [cutoff],
      );
      const toolReceipts = await this.db.run(
        `DELETE FROM rev4_tool_receipts
           WHERE created_at <= ? AND (
             run_id IS NULL OR
             NOT EXISTS (SELECT 1 FROM rev4_runs r WHERE r.id::text = run_id) OR
             run_id IN (
               SELECT id::text FROM rev4_runs
               WHERE state IN ('completed', 'failed', 'cancelled')
             )
           )`,
        [cutoff],
      );
      return { runEvents, toolReceipts };
    });
  }

  async history(
    ownerId: string,
    conversationId: string,
    currentMessageId: string,
  ): Promise<Array<{ id: string; role: "user" | "assistant"; text: string }>> {
    await this.assertConversationOwner(ownerId, conversationId);
    const rows = (await this.db.all(
      `SELECT id, role, content FROM rev4_messages
         WHERE owner_id = ? AND conversation_id = ? AND id <> ?
         ORDER BY created_at DESC, id DESC LIMIT 20`,
      [ownerId, conversationId, currentMessageId],
    )) as Array<{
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

  async appendEvent(runId: string, value: unknown): Promise<boolean> {
    const hasExplicitTimestamp =
      value !== null &&
      typeof value === "object" &&
      typeof (value as { timestamp?: unknown }).timestamp === "string";
    const event = Rev4CoreEventSchema.parse(value);
    if (event.runId !== runId) throw new Error("Event run ID does not match.");
    const eventJson = JSON.stringify(event);
    const eventBytes = Buffer.byteLength(eventJson, "utf8");
    return this.db.transaction(async () => {
      await this.lockWrites();
      const run = (await this.db.get(
        "SELECT state, conversation_id, owner_id FROM rev4_runs WHERE id = ?",
        [runId],
      )) as
        | {
            state: Rev4RunRecord["state"];
            conversation_id: string;
            owner_id: string;
          }
        | undefined;
      if (!run) throw new NotFoundException("Run not found.");
      if (["completed", "failed", "cancelled"].includes(run.state)) {
        return false;
      }
      const existing = (await this.db.get(
        "SELECT event_json FROM rev4_run_events WHERE run_id = ? AND seq = ?",
        [runId, event.seq],
      )) as { event_json: string } | undefined;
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
        return false;
      }

      const total = (await this.db.get(
        "SELECT COALESCE(SUM(event_bytes), 0) AS size FROM rev4_run_events WHERE run_id = ?",
        [runId],
      )) as { size: number };
      if (total.size + eventBytes > MAX_RUN_EVENT_BYTES) {
        throw new Error("Run event journal exceeded its 2 MiB limit.");
      }
      await this.db.run(
        `INSERT INTO rev4_run_events(run_id, seq, event_json, event_bytes, created_at)
           VALUES (?, ?, ?, ?, ?)`,
        [runId, event.seq, eventJson, eventBytes, event.timestamp],
      );

      if (event.type === "text.final") {
        await this.db.run(
          `INSERT INTO rev4_messages
              (id, conversation_id, owner_id, run_id, role, content, created_at)
             VALUES (?, ?, ?, ?, 'assistant', ?, ?)
             ON CONFLICT DO NOTHING`,
          [
            randomUUID(),
            run.conversation_id,
            run.owner_id,
            runId,
            event.data.text,
            event.timestamp,
          ],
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
      await this.db.run(
        `UPDATE rev4_runs SET state = ?, updated_at = ?, terminal_at = COALESCE(?, terminal_at),
             error_code = COALESCE(?, error_code)
           WHERE id = ?`,
        [nextState, event.timestamp, terminalAt, errorCode, runId],
      );
      if (event.type === "text.final" || event.type === "run.state") {
        await this.db.run(
          "UPDATE rev4_conversations SET updated_at = ? WHERE id = ?",
          [event.timestamp, run.conversation_id],
        );
      }
      return true;
    });
  }

  async failRun(runId: string, code = "MODEL_UNAVAILABLE"): Promise<void> {
    const safeCode = code;
    return this.db.transaction(async () => {
      await this.lockWrites();
      const run = (await this.db.get(
        "SELECT state, epoch, user_message_id FROM rev4_runs WHERE id = ?",
        [runId],
      )) as
        | {
            state: Rev4RunRecord["state"];
            epoch: number;
            user_message_id: string;
          }
        | undefined;
      if (!run || ["completed", "failed", "cancelled"].includes(run.state)) {
        return;
      }

      const stored = (await this.db.all(
        "SELECT seq, event_json FROM rev4_run_events WHERE run_id = ? ORDER BY seq",
        [runId],
      )) as Array<{ seq: number; event_json: string }>;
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
      const add = async (event: unknown): Promise<void> => {
        const parsed = Rev4CoreEventSchema.parse(event);
        const json = JSON.stringify(parsed);
        await this.db.run(
          `INSERT INTO rev4_run_events(run_id, seq, event_json, event_bytes, created_at)
             VALUES (?, ?, ?, ?, ?)`,
          [runId, parsed.seq, json, Buffer.byteLength(json), terminalAt],
        );
        sequence += 1;
      };
      if (!hasAccepted) {
        await add({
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
        await add({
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
          await add({
            contractVersion: "r4-ipc/0.2",
            runId,
            epoch: run.epoch,
            seq: sequence,
            timestamp: terminalAt,
            type: "response.completed",
            data: { messageId: run.user_message_id },
          });
        }
        await add({
          contractVersion: "r4-ipc/0.2",
          runId,
          epoch: run.epoch,
          seq: sequence,
          timestamp: terminalAt,
          type: "run.state",
          data: { state: "completed" },
        });
        await this.db.run(
          `UPDATE rev4_runs SET state = 'completed', error_code = NULL, updated_at = ?, terminal_at = ?
             WHERE id = ? AND state IN ('accepted', 'running')`,
          [terminalAt, terminalAt, runId],
        );
      } else {
        if (!existingError) {
          await add({
            contractVersion: "r4-ipc/0.2",
            runId,
            epoch: run.epoch,
            seq: sequence,
            timestamp: terminalAt,
            type: "run.error",
            data: { code: safeCode, retryable: false },
          });
        }
        await add({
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
        await this.db.run(
          `UPDATE rev4_runs SET state = 'failed', error_code = ?, updated_at = ?, terminal_at = ?
             WHERE id = ? AND state IN ('accepted', 'running')`,
          [storedErrorCode, terminalAt, terminalAt, runId],
        );
      }
    });
  }

  /** Fails or completes runs left active when the single local API process stopped. */
  async recoverInterruptedRuns(): Promise<{
    failed: number;
    completed: number;
  }> {
    const activeRuns = (await this.db.all(
      `SELECT id FROM rev4_runs WHERE state IN ('accepted', 'running') ORDER BY created_at`,
      [],
    )) as Array<{ id: string }>;
    let failed = 0;
    let completed = 0;
    for (const run of activeRuns) {
      await this.failRun(run.id, "RUN_INTERRUPTED");
      const current = (await this.db.get(
        "SELECT state FROM rev4_runs WHERE id = ?",
        [run.id],
      )) as { state: Rev4RunRecord["state"] } | undefined;
      if (current?.state === "failed") failed += 1;
      if (current?.state === "completed") completed += 1;
    }
    return { failed, completed };
  }

  async cancelRun(ownerId: string, runId: string): Promise<boolean> {
    const current = await this.getRun(ownerId, runId);
    if (["completed", "failed", "cancelled"].includes(current.state))
      return false;
    return this.db.transaction(async () => {
      await this.lockWrites();
      const terminalAt = new Date().toISOString();
      const max = (await this.db.get(
        "SELECT COALESCE(MAX(seq), 0) AS seq FROM rev4_run_events WHERE run_id = ?",
        [runId],
      )) as { seq: number };
      const events = (await this.db.all(
        "SELECT event_json FROM rev4_run_events WHERE run_id = ?",
        [runId],
      )) as Array<{ event_json: string }>;
      const hasAccepted = events.some((row) => {
        const event = JSON.parse(row.event_json) as Rev4CoreEvent;
        return event.type === "run.state" && event.data.state === "accepted";
      });
      let sequence = max.seq + 1;
      const add = async (event: unknown): Promise<void> => {
        const parsed = Rev4CoreEventSchema.parse(event);
        const json = JSON.stringify(parsed);
        await this.db.run(
          `INSERT INTO rev4_run_events(run_id, seq, event_json, event_bytes, created_at)
             VALUES (?, ?, ?, ?, ?)`,
          [runId, parsed.seq, json, Buffer.byteLength(json), terminalAt],
        );
        sequence += 1;
      };
      if (!hasAccepted) {
        await add({
          contractVersion: "r4-ipc/0.2",
          runId,
          epoch: current.epoch,
          seq: sequence,
          timestamp: terminalAt,
          type: "run.state",
          data: { state: "accepted" },
        });
      }
      await add({
        contractVersion: "r4-ipc/0.2",
        runId,
        epoch: current.epoch,
        seq: sequence,
        timestamp: terminalAt,
        type: "run.state",
        data: { state: "cancelled" },
      });
      const updated = await this.db.run(
        `UPDATE rev4_runs SET state = 'cancelled', updated_at = ?, terminal_at = ?
           WHERE id = ? AND owner_id = ? AND state IN ('accepted', 'running')`,
        [terminalAt, terminalAt, runId, ownerId],
      );
      return updated === 1;
    });
  }

  private async assertConversationOwner(
    ownerId: string,
    conversationId: string,
  ): Promise<void> {
    const row = await this.db.get(
      `SELECT id FROM rev4_conversations
         WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`,
      [conversationId, ownerId],
    );
    if (!row) throw new NotFoundException("Conversation not found.");
  }

  private async insertRunStateEvent(
    runId: string,
    epoch: number,
    seq: number,
    state: "accepted" | "cancelled",
    createdAt: string,
  ): Promise<void> {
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
    await this.db.run(
      `INSERT INTO rev4_run_events(run_id, seq, event_json, event_bytes, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      [runId, seq, eventJson, Buffer.byteLength(eventJson), createdAt],
    );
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
