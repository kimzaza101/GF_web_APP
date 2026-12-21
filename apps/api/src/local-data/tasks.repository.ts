import crypto from "node:crypto";
import { Inject, Injectable, Optional } from "@nestjs/common";
import { type Task } from "@secretary/contracts";
import { LocalDatabase } from "./database.js";
import {
  readEnum,
  readNumber,
  readOptionalString,
  readRequiredString,
  type SqliteParameter,
  type SqliteRow,
} from "./sqlite-mapping.js";

@Injectable()
export class TasksRepository {
  private readonly db;

  constructor(
    @Optional()
    @Inject(LocalDatabase)
    localDatabase: LocalDatabase = LocalDatabase.getInstance(),
  ) {
    this.db = localDatabase.db;
  }

  public list(
    userId: string,
    options: {
      status?: "todo" | "doing" | "done";
      priority?: "low" | "medium" | "high";
      limit?: number;
      cursor?: { created_at: string; id: string };
    } = {},
  ): Task[] {
    const limit = options.limit || 50;
    const conditions: string[] = ["user_id = ?"];
    const params: SqliteParameter[] = [userId];

    if (options.status) {
      conditions.push("status = ?");
      params.push(options.status);
    }
    if (options.priority) {
      conditions.push("priority = ?");
      params.push(options.priority);
    }
    if (options.cursor) {
      conditions.push("(created_at < ? OR (created_at = ? AND id < ?))");
      params.push(
        options.cursor.created_at,
        options.cursor.created_at,
        options.cursor.id,
      );
    }

    const sql = `
      SELECT id, user_id, title, description, status, priority, due_date, due_at, completed_at, version, created_at, updated_at
      FROM tasks
      WHERE ${conditions.join(" AND ")}
      ORDER BY created_at DESC, id DESC
      LIMIT ?
    `;
    params.push(limit);

    const rows = this.db.prepare(sql).all(...params);
    return rows.map((r) => this.mapRow(r));
  }

  public getById(userId: string, id: string): Task | null {
    const row = this.db
      .prepare(
        "SELECT id, user_id, title, description, status, priority, due_date, due_at, completed_at, version, created_at, updated_at FROM tasks WHERE id = ? AND user_id = ?",
      )
      .get(id, userId);
    return row ? this.mapRow(row) : null;
  }

  public listWriteTargets(userId: string) {
    return this.db
      .prepare("SELECT id, title, version FROM tasks WHERE user_id = ?")
      .all(userId)
      .map((row) => ({
        id: readRequiredString(row, "id"),
        title: readRequiredString(row, "title"),
        version: readNumber(row, "version"),
      }));
  }

  public findByIdempotency(
    userId: string,
    key: string,
    hash: string,
  ): { task: Task | null; conflict: boolean } {
    const row = this.db
      .prepare(
        "SELECT id, user_id, title, description, status, priority, due_date, due_at, completed_at, version, idempotency_hash, created_at, updated_at FROM tasks WHERE user_id = ? AND idempotency_key = ?",
      )
      .get(userId, key);

    if (!row) return { task: null, conflict: false };
    if (row.idempotency_hash !== hash) return { task: null, conflict: true };
    return { task: this.mapRow(row), conflict: false };
  }

  public create(
    userId: string,
    data: {
      title: string;
      description?: string | null;
      priority?: "low" | "medium" | "high";
      due_date?: string | null;
      due_at?: string | null;
      idempotencyKey?: string;
      idempotencyHash?: string;
    },
    idempotency?: { key: string; hash: string },
  ): Task {
    const key = idempotency?.key || data.idempotencyKey;
    const hash =
      idempotency?.hash ||
      data.idempotencyHash ||
      (key ? "default_hash" : undefined);

    if (key && hash) {
      const existing = this.findByIdempotency(userId, key, hash);
      if (existing.conflict) {
        throw new Error("IDEMPOTENCY_CONFLICT");
      }
      if (existing.task) {
        return existing.task;
      }
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const priority = data.priority || "medium";
    const status = "todo";
    const version = 1;

    const stmt = this.db.prepare(`
      INSERT INTO tasks (id, user_id, title, description, status, priority, due_date, due_at, completed_at, version, idempotency_key, idempotency_hash, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      id,
      userId,
      data.title,
      data.description || null,
      status,
      priority,
      data.due_date || null,
      data.due_at || null,
      version,
      key || null,
      hash || null,
      now,
      now,
    );

    return this.getById(userId, id)!;
  }

  public patch(
    userId: string,
    id: string,
    patch: {
      title?: string;
      description?: string | null;
      status?: "todo" | "doing" | "done";
      priority?: "low" | "medium" | "high";
      due_date?: string | null;
      due_at?: string | null;
    },
    expectedVersion?: number,
  ): Task | null {
    const existing = this.getById(userId, id);
    if (!existing) return null;

    if (expectedVersion !== undefined && existing.version !== expectedVersion) {
      throw new Error("VERSION_CONFLICT");
    }

    const updates: string[] = ["version = version + 1", "updated_at = ?"];
    const now = new Date().toISOString();
    const params: SqliteParameter[] = [now];

    if (patch.title !== undefined) {
      updates.push("title = ?");
      params.push(patch.title);
    }
    if (patch.description !== undefined) {
      updates.push("description = ?");
      params.push(patch.description);
    }
    if (patch.priority !== undefined) {
      updates.push("priority = ?");
      params.push(patch.priority);
    }
    if (patch.status !== undefined) {
      updates.push("status = ?");
      params.push(patch.status);
      if (patch.status === "done" && existing.status !== "done") {
        updates.push("completed_at = ?");
        params.push(now);
      } else if (patch.status !== "done") {
        updates.push("completed_at = NULL");
      }
    }
    if (patch.due_date !== undefined) {
      updates.push("due_date = ?");
      params.push(patch.due_date);
    }
    if (patch.due_at !== undefined) {
      updates.push("due_at = ?");
      params.push(patch.due_at);
    }

    params.push(id, userId);
    if (expectedVersion !== undefined) {
      params.push(expectedVersion);
    }

    const sql = `
      UPDATE tasks
      SET ${updates.join(", ")}
      WHERE id = ? AND user_id = ? ${expectedVersion !== undefined ? "AND version = ?" : ""}
    `;

    const info = this.db.prepare(sql).run(...params);
    if (info.changes === 0) {
      throw new Error("VERSION_CONFLICT");
    }

    return this.getById(userId, id);
  }

  public delete(userId: string, id: string): boolean {
    const info = this.db
      .prepare("DELETE FROM tasks WHERE id = ? AND user_id = ?")
      .run(id, userId);
    return info.changes > 0;
  }

  public getTodayTasks(
    userId: string,
    todayDateStr: string,
    limit: number = 100,
  ): Task[] {
    if (!Number.isInteger(limit) || limit < 1 || limit > 101) {
      throw new Error("INVALID_LIMIT");
    }
    const sql = `
      SELECT id, user_id, title, description, status, priority, due_date, due_at, completed_at, version, created_at, updated_at
      FROM tasks
      WHERE user_id = ? AND status IN ('todo', 'doing')
        AND (due_date = ? OR substr(due_at, 1, 10) = ? OR due_date < ? OR substr(due_at, 1, 10) < ?)
      ORDER BY priority DESC, created_at ASC
      LIMIT ?
    `;
    const rows = this.db
      .prepare(sql)
      .all(
        userId,
        todayDateStr,
        todayDateStr,
        todayDateStr,
        todayDateStr,
        limit,
      );
    return rows.map((r) => this.mapRow(r));
  }

  private mapRow(r: SqliteRow): Task {
    return {
      id: readRequiredString(r, "id"),
      user_id: readRequiredString(r, "user_id"),
      title: readRequiredString(r, "title"),
      description: readOptionalString(r, "description"),
      status: readEnum(r, "status", ["todo", "doing", "done"]),
      priority: readEnum(r, "priority", ["low", "medium", "high"]),
      due_date: readOptionalString(r, "due_date"),
      due_at: readOptionalString(r, "due_at"),
      completed_at: readOptionalString(r, "completed_at"),
      version: readNumber(r, "version"),
      created_at: readRequiredString(r, "created_at"),
      updated_at: readRequiredString(r, "updated_at"),
    };
  }
}
