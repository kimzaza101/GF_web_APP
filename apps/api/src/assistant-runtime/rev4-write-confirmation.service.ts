import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import {
  Rev4WriteConfirmationDecisionResponseSchema,
  Rev4WriteConfirmationListSchema,
  Rev4WriteConfirmationSummarySchema,
  Rev4WriteExecutorKeySchema,
  type Rev4WriteConfirmationDecisionResponse,
  type Rev4WriteConfirmationSummary,
  type Rev4WriteExecutorKey,
} from "@secretary/contracts";
import { LocalDatabase } from "../local-data/database.js";
import {
  computeWriteConfirmationActionHash,
  verifyWriteConfirmationActionHash,
  type WriteConfirmationBinding,
} from "../local-data/write-confirmation-hash.js";
import {
  WriteToolExecutor,
  type WriteToolResult,
} from "../local-data/write-tool-executor.js";

export const WRITE_CONFIRMATION_TTL_MS = 5 * 60 * 1000;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface RawWriteConfirmationRow {
  id: string;
  owner_id: string;
  run_id: string;
  conversation_id: string;
  step_id: string;
  tool_name: Rev4WriteExecutorKey;
  status:
    "pending" | "confirmed" | "cancelled" | "expired" | "conflict" | "failed";
  summary: string;
  args_json: string;
  action_hash: string;
  expires_at: string;
  created_at: string;
  updated_at: string;
  decided_at: string | null;
  result_entity_id: string | null;
  error_code: string | null;
  receipt_json: string | null;
}

function summarizeWriteAction(
  toolName: Rev4WriteExecutorKey,
  args: Record<string, unknown>,
  targetTitle?: string,
): string {
  switch (toolName) {
    case "tasks.create": {
      const title = String(args["title"] ?? "");
      const due =
        typeof args["due_at"] === "string"
          ? ` กำหนดส่ง ${args["due_at"]}`
          : typeof args["due_date"] === "string"
            ? ` กำหนดส่ง ${args["due_date"]}`
            : "";
      const priority =
        typeof args["priority"] === "string"
          ? ` ความสำคัญ ${args["priority"]}`
          : "";
      return `เพิ่มงานใหม่: "${title}"${due}${priority}`.slice(0, 500);
    }
    case "tasks.complete": {
      const id = String(args["id"] ?? "");
      return `ทำเครื่องหมายงาน "${targetTitle ?? "ไม่พบรายการ"}" เสร็จสิ้น (รหัส ${id.slice(0, 8)}…, เวอร์ชัน ${String(args["expected_version"] ?? 1)})`.slice(
        0,
        500,
      );
    }
    case "tasks.update": {
      const id = String(args["id"] ?? "");
      return summarizePatch(
        `แก้ไขงาน "${targetTitle ?? "ไม่พบรายการ"}" (รหัส ${id.slice(0, 8)}…, เวอร์ชัน ${String(args["expected_version"] ?? 1)}): `,
        args["patch"],
      );
    }
    case "events.create": {
      const title = String(args["title"] ?? "");
      const startAt = String(args["start_at"] ?? "");
      const endAt =
        typeof args["end_at"] === "string" ? ` ถึง ${args["end_at"]}` : "";
      const location =
        typeof args["location"] === "string" && args["location"]
          ? ` สถานที่ ${args["location"]}`
          : "";
      return `สร้างนัดหมายใหม่: "${title}" เวลา ${startAt}${endAt}${location}`.slice(
        0,
        500,
      );
    }
    case "events.update": {
      const id = String(args["id"] ?? "");
      return summarizePatch(
        `แก้ไขนัดหมาย "${targetTitle ?? "ไม่พบรายการ"}" (รหัส ${id.slice(0, 8)}…, เวอร์ชัน ${String(args["expected_version"] ?? 1)}): `,
        args["patch"],
      );
    }
    case "notes.create": {
      const title =
        typeof args["title"] === "string" && args["title"].trim()
          ? `"${args["title"].trim()}" — `
          : "";
      const content = String(args["content"] ?? "").slice(0, 140);
      return `สร้างโน้ตใหม่: ${title}${content}`.slice(0, 500);
    }
    case "notes.update": {
      const id = String(args["id"] ?? "");
      return summarizePatch(
        `แก้ไขโน้ต "${targetTitle ?? "ไม่พบรายการ"}" (รหัส ${id.slice(0, 8)}…, เวอร์ชัน ${String(args["expected_version"] ?? 1)}): `,
        args["patch"],
      );
    }
  }
}

function summarizePatch(prefix: string, patch: unknown): string {
  const entries =
    patch && typeof patch === "object" && !Array.isArray(patch)
      ? Object.entries(patch)
      : [];
  if (entries.length === 0) return prefix.slice(0, 500);
  const keysLength = entries.reduce(
    (total, [key]) => total + key.length + 1,
    0,
  );
  const valueBudget = Math.max(
    0,
    Math.floor(
      (500 - prefix.length - keysLength - (entries.length - 1) * 2) /
        entries.length,
    ),
  );
  const changes = entries
    .map(([key, value]) => {
      const fullValue = JSON.stringify(value) ?? String(value);
      const preview =
        fullValue.length <= valueBudget
          ? fullValue
          : `${fullValue.slice(0, Math.max(0, valueBudget - 1))}…`;
      return `${key}=${preview}`;
    })
    .join(", ");
  return `${prefix}${changes}`.slice(0, 500);
}

function mapSummary(
  row: RawWriteConfirmationRow,
): Rev4WriteConfirmationSummary {
  const parsedArgs = JSON.parse(row.args_json) as Record<string, unknown>;
  return Rev4WriteConfirmationSummarySchema.parse({
    confirmationId: row.id,
    runId: row.run_id,
    conversationId: row.conversation_id,
    stepId: row.step_id,
    toolName: row.tool_name,
    status: row.status,
    summary: row.summary,
    arguments: parsedArgs,
    actionHash: row.action_hash,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    decidedAt: row.decided_at,
    resultEntityId: row.result_entity_id,
    errorCode: row.error_code,
  });
}

@Injectable()
export class Rev4WriteConfirmationService {
  constructor(
    @Inject(LocalDatabase)
    private readonly localDatabase: LocalDatabase = LocalDatabase.getInstance(),
    @Inject(WriteToolExecutor)
    private readonly writeToolExecutor?: WriteToolExecutor,
  ) {}

  private get db() {
    return this.localDatabase.db;
  }

  stageProposal(input: {
    ownerId: string;
    runId: string;
    conversationId: string;
    stepId: string;
    toolName: string;
    args: Record<string, unknown>;
    nowIso?: string;
    expiresAtIso?: string;
  }): Rev4WriteConfirmationSummary {
    const parsedTool = Rev4WriteExecutorKeySchema.safeParse(input.toolName);
    if (!parsedTool.success) {
      throw new BadRequestException("Unsupported write tool name.");
    }
    const toolName = parsedTool.data;
    const nowMs = input.nowIso ? Date.parse(input.nowIso) : Date.now();
    const createdAt = new Date(nowMs).toISOString();
    const expiresAt =
      input.expiresAtIso ??
      new Date(nowMs + WRITE_CONFIRMATION_TTL_MS).toISOString();

    const binding: WriteConfirmationBinding = {
      ownerId: input.ownerId,
      runId: input.runId,
      toolName,
      args: input.args,
      expiresAt,
    };
    const actionHash = computeWriteConfirmationActionHash(binding);
    const table = toolName.startsWith("tasks.")
      ? "tasks"
      : toolName.startsWith("events.")
        ? "events"
        : "notes";
    const target =
      toolName.endsWith(".create") || typeof input.args["id"] !== "string"
        ? undefined
        : (this.db
            .prepare(`SELECT title FROM ${table} WHERE id = ? AND user_id = ?`)
            .get(input.args["id"], input.ownerId) as
            { title: string | null } | undefined);
    const summary = summarizeWriteAction(
      toolName,
      input.args,
      target ? target.title || "ไม่มีชื่อ" : undefined,
    );
    const argsJson = JSON.stringify(input.args);

    const ownsTransaction = !this.db.inTransaction;
    if (ownsTransaction) {
      this.db.exec("BEGIN IMMEDIATE;");
    }
    try {
      const existing = this.db
        .prepare(
          `SELECT * FROM rev4_write_confirmations WHERE run_id = ? AND step_id = ?`,
        )
        .get(input.runId, input.stepId) as unknown as
        RawWriteConfirmationRow | undefined;
      if (existing) {
        if (
          existing.owner_id !== input.ownerId ||
          existing.tool_name !== toolName ||
          existing.args_json !== argsJson
        ) {
          throw new ConflictException(
            "Write confirmation step replay does not match the original proposal.",
          );
        }
        if (ownsTransaction) {
          this.db.exec("COMMIT;");
        }
        return mapSummary(existing);
      }

      const id = randomUUID();
      this.db
        .prepare(
          `INSERT INTO rev4_write_confirmations(
            id, owner_id, run_id, conversation_id, step_id, tool_name,
            status, summary, args_json, action_hash, expires_at,
            created_at, updated_at, decided_at, result_entity_id, error_code, receipt_json
          ) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, NULL)`,
        )
        .run(
          id,
          input.ownerId,
          input.runId,
          input.conversationId,
          input.stepId,
          toolName,
          summary,
          argsJson,
          actionHash,
          expiresAt,
          createdAt,
          createdAt,
        );
      const inserted = this.db
        .prepare(`SELECT * FROM rev4_write_confirmations WHERE id = ?`)
        .get(id) as unknown as RawWriteConfirmationRow;
      if (ownsTransaction) {
        this.db.exec("COMMIT;");
      }
      return mapSummary(inserted);
    } catch (error) {
      if (ownsTransaction) {
        try {
          this.db.exec("ROLLBACK;");
        } catch {
          // Preserve original transaction failure.
        }
      }
      throw error;
    }
  }

  listByConversation(
    ownerId: string,
    conversationId: string,
  ): Rev4WriteConfirmationSummary[] {
    if (!UUID_REGEX.test(ownerId) || !UUID_REGEX.test(conversationId)) {
      throw new BadRequestException("Invalid owner or conversation ID.");
    }
    const nowIso = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE rev4_write_confirmations
         SET status = 'expired', error_code = 'CONFIRMATION_EXPIRED', updated_at = ?
         WHERE owner_id = ? AND conversation_id = ? AND status = 'pending' AND expires_at <= ?`,
      )
      .run(nowIso, ownerId, conversationId, nowIso);

    const rows = this.db
      .prepare(
        `SELECT * FROM rev4_write_confirmations
         WHERE owner_id = ? AND conversation_id = ?
         ORDER BY created_at DESC, id DESC
         LIMIT 50`,
      )
      .all(ownerId, conversationId) as unknown as RawWriteConfirmationRow[];

    return Rev4WriteConfirmationListSchema.parse(rows.map(mapSummary));
  }

  confirm(
    ownerId: string,
    conversationId: string,
    confirmationId: string,
    actionHash: string,
  ): Rev4WriteConfirmationDecisionResponse {
    if (
      !UUID_REGEX.test(ownerId) ||
      !UUID_REGEX.test(conversationId) ||
      !UUID_REGEX.test(confirmationId)
    ) {
      throw new BadRequestException("Invalid confirmation identifiers.");
    }
    if (!this.writeToolExecutor) {
      throw new BadRequestException("Write tool executor is not configured.");
    }

    this.db.exec("BEGIN IMMEDIATE;");
    try {
      const row = this.db
        .prepare(
          `SELECT * FROM rev4_write_confirmations
           WHERE id = ? AND owner_id = ? AND conversation_id = ?`,
        )
        .get(confirmationId, ownerId, conversationId) as
        RawWriteConfirmationRow | undefined;
      if (!row) {
        throw new NotFoundException("Write confirmation not found.");
      }

      const args = JSON.parse(row.args_json) as Record<string, unknown>;
      const binding: WriteConfirmationBinding = {
        ownerId: row.owner_id,
        runId: row.run_id,
        toolName: row.tool_name,
        args,
        expiresAt: row.expires_at,
      };

      if (
        !verifyWriteConfirmationActionHash(binding, actionHash) ||
        !verifyWriteConfirmationActionHash(binding, row.action_hash)
      ) {
        this.db.exec("ROLLBACK;");
        throw new ConflictException({
          code: "CONFIRMATION_HASH_MISMATCH",
          message:
            "Write confirmation action hash does not match the staged proposal.",
        });
      }

      if (row.status === "confirmed") {
        this.db.exec("COMMIT;");
        const storedResult = row.receipt_json
          ? (JSON.parse(row.receipt_json) as WriteToolResult)
          : null;
        return Rev4WriteConfirmationDecisionResponseSchema.parse({
          confirmation: mapSummary(row),
          replayed: true,
          result: storedResult
            ? {
                tool: storedResult.tool,
                action: storedResult.action,
                entityId: storedResult.entityId,
                entity: (storedResult.entity ?? null) as Record<
                  string,
                  unknown
                > | null,
              }
            : null,
        });
      }

      if (row.status === "cancelled") {
        this.db.exec("ROLLBACK;");
        throw new ConflictException({
          code: "CONFIRMATION_CANCELLED",
          message: "Write confirmation was already cancelled.",
        });
      }

      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      if (row.status === "expired" || Date.parse(row.expires_at) <= nowMs) {
        if (row.status === "pending") {
          this.db
            .prepare(
              `UPDATE rev4_write_confirmations
               SET status = 'expired', error_code = 'CONFIRMATION_EXPIRED', updated_at = ?
               WHERE id = ? AND owner_id = ?`,
            )
            .run(nowIso, row.id, ownerId);
        }
        this.db.exec("COMMIT;");
        throw new ConflictException({
          code: "CONFIRMATION_EXPIRED",
          message: "Write confirmation has expired.",
        });
      }

      if (row.status !== "pending") {
        this.db.exec("ROLLBACK;");
        throw new ConflictException({
          code: row.error_code || "CONFIRMATION_NOT_PENDING",
          message: "Write confirmation is no longer pending.",
        });
      }

      let executionResult: WriteToolResult;
      try {
        executionResult = this.writeToolExecutor.execute(
          ownerId,
          row.tool_name,
          args,
        );
        if (!executionResult.entity) {
          throw new NotFoundException("Target record not found for owner.");
        }
      } catch (error) {
        if (error instanceof NotFoundException) {
          this.db.exec("ROLLBACK;");
          throw error;
        }
        const isVersionConflict =
          error instanceof ConflictException ||
          (error instanceof Error && /version|conflict/iu.test(error.message));
        const nextStatus = isVersionConflict ? "conflict" : "failed";
        const errorCode = isVersionConflict
          ? "VERSION_CONFLICT"
          : "INVALID_ARGUMENTS";
        this.db
          .prepare(
            `UPDATE rev4_write_confirmations
             SET status = ?, decided_at = ?, updated_at = ?, error_code = ?
             WHERE id = ? AND owner_id = ?`,
          )
          .run(nextStatus, nowIso, nowIso, errorCode, row.id, ownerId);
        this.db.exec("COMMIT;");
        if (isVersionConflict) {
          throw new ConflictException({
            code: "VERSION_CONFLICT",
            message:
              "ข้อมูลเป้าหมายถูกแก้ไขไปก่อนหน้านี้ กรุณาตรวจสอบข้อมูลล่าสุดแล้วลองใหม่",
          });
        }
        throw new BadRequestException({
          code: errorCode,
          message:
            error instanceof Error
              ? error.message
              : "Write tool execution failed.",
        });
      }

      this.db
        .prepare(
          `UPDATE rev4_write_confirmations
           SET status = 'confirmed',
               decided_at = ?,
               updated_at = ?,
               result_entity_id = ?,
               receipt_json = ?,
               error_code = NULL
           WHERE id = ? AND owner_id = ?`,
        )
        .run(
          nowIso,
          nowIso,
          executionResult.entityId,
          JSON.stringify(executionResult),
          row.id,
          ownerId,
        );

      const updatedRow = this.db
        .prepare(`SELECT * FROM rev4_write_confirmations WHERE id = ?`)
        .get(row.id) as unknown as RawWriteConfirmationRow;
      this.db.exec("COMMIT;");

      return Rev4WriteConfirmationDecisionResponseSchema.parse({
        confirmation: mapSummary(updatedRow),
        replayed: false,
        result: {
          tool: executionResult.tool,
          action: executionResult.action,
          entityId: executionResult.entityId,
          entity: (executionResult.entity ?? null) as Record<
            string,
            unknown
          > | null,
        },
      });
    } catch (error) {
      try {
        if (this.db.inTransaction) {
          this.db.exec("ROLLBACK;");
        }
      } catch {
        // Ignore rollback error if transaction was already committed/rolled back.
      }
      throw error;
    }
  }

  cancel(
    ownerId: string,
    conversationId: string,
    confirmationId: string,
  ): Rev4WriteConfirmationDecisionResponse {
    if (
      !UUID_REGEX.test(ownerId) ||
      !UUID_REGEX.test(conversationId) ||
      !UUID_REGEX.test(confirmationId)
    ) {
      throw new BadRequestException("Invalid confirmation identifiers.");
    }

    this.db.exec("BEGIN IMMEDIATE;");
    try {
      const row = this.db
        .prepare(
          `SELECT * FROM rev4_write_confirmations
           WHERE id = ? AND owner_id = ? AND conversation_id = ?`,
        )
        .get(confirmationId, ownerId, conversationId) as
        RawWriteConfirmationRow | undefined;
      if (!row) {
        throw new NotFoundException("Write confirmation not found.");
      }

      if (row.status === "cancelled") {
        this.db.exec("COMMIT;");
        return Rev4WriteConfirmationDecisionResponseSchema.parse({
          confirmation: mapSummary(row),
          replayed: true,
          result: null,
        });
      }

      if (row.status !== "pending") {
        this.db.exec("ROLLBACK;");
        throw new ConflictException({
          code: "CONFIRMATION_NOT_PENDING",
          message: "Only pending write confirmations can be cancelled.",
        });
      }

      const nowIso = new Date().toISOString();
      this.db
        .prepare(
          `UPDATE rev4_write_confirmations
           SET status = 'cancelled', decided_at = ?, updated_at = ?
           WHERE id = ? AND owner_id = ?`,
        )
        .run(nowIso, nowIso, row.id, ownerId);
      const updatedRow = this.db
        .prepare(`SELECT * FROM rev4_write_confirmations WHERE id = ?`)
        .get(row.id) as unknown as RawWriteConfirmationRow;
      this.db.exec("COMMIT;");

      return Rev4WriteConfirmationDecisionResponseSchema.parse({
        confirmation: mapSummary(updatedRow),
        replayed: false,
        result: null,
      });
    } catch (error) {
      try {
        if (this.db.inTransaction) {
          this.db.exec("ROLLBACK;");
        }
      } catch {
        // Ignore rollback error.
      }
      throw error;
    }
  }
}
