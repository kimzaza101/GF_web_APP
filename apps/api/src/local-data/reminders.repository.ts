import crypto from "node:crypto";
import { Injectable } from "@nestjs/common";
import type {
  Reminder as ReminderContract,
  ReminderCreate,
} from "@secretary/contracts";
import { LocalDatabase } from "./database.js";
import {
  readEnum,
  readOptionalString,
  readRequiredString,
  type SqliteParameter,
  type SqliteRow,
} from "./sqlite-mapping.js";

export type Reminder = ReminderContract;

@Injectable()
export class RemindersRepository {
  private readonly db = LocalDatabase.getInstance().db;

  public create(userId: string, data: ReminderCreate): Reminder {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT INTO reminders (id, user_id, title, remind_at, status, target_type, target_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?)
    `);

    stmt.run(
      id,
      userId,
      data.title,
      data.remind_at,
      data.target_type ?? null,
      data.target_id ?? null,
      now,
      now,
    );

    return this.getById(userId, id)!;
  }

  public getById(userId: string, id: string): Reminder | null {
    const row = this.db
      .prepare(
        "SELECT id, user_id, title, remind_at, status, target_type, target_id, created_at, updated_at FROM reminders WHERE id = ? AND user_id = ?",
      )
      .get(id, userId);
    return row ? this.mapRow(row) : null;
  }

  public list(
    userId: string,
    status?: "pending" | "fired" | "cancelled",
  ): Reminder[] {
    const conditions = ["user_id = ?"];
    const params: SqliteParameter[] = [userId];
    if (status) {
      conditions.push("status = ?");
      params.push(status);
    }
    const sql = `
      SELECT id, user_id, title, remind_at, status, target_type, target_id, created_at, updated_at
      FROM reminders
      WHERE ${conditions.join(" AND ")}
      ORDER BY remind_at ASC, id ASC
      LIMIT 100
    `;
    const rows = this.db.prepare(sql).all(...params);
    return rows.map((r) => this.mapRow(r));
  }

  public listDue(userId: string, asOfTime: string): Reminder[] {
    const sql = `
      SELECT id, user_id, title, remind_at, status, target_type, target_id, created_at, updated_at
      FROM reminders
      WHERE user_id = ? AND status = 'pending' AND remind_at <= ?
      ORDER BY remind_at ASC, id ASC
      LIMIT 100
    `;
    const rows = this.db.prepare(sql).all(userId, asOfTime);
    return rows.map((r) => this.mapRow(r));
  }

  public markFired(userId: string, id: string): Reminder | null {
    const now = new Date().toISOString();
    this.db
      .prepare(
        "UPDATE reminders SET status = 'fired', updated_at = ? WHERE id = ? AND user_id = ? AND status = 'pending'",
      )
      .run(now, id, userId);
    return this.getById(userId, id);
  }

  public cancel(userId: string, id: string): Reminder | null {
    const now = new Date().toISOString();
    this.db
      .prepare(
        "UPDATE reminders SET status = 'cancelled', updated_at = ? WHERE id = ? AND user_id = ? AND status = 'pending'",
      )
      .run(now, id, userId);
    return this.getById(userId, id);
  }

  private mapRow(row: SqliteRow): Reminder {
    return {
      id: readRequiredString(row, "id"),
      user_id: readRequiredString(row, "user_id"),
      title: readRequiredString(row, "title"),
      remind_at: readRequiredString(row, "remind_at"),
      status: readEnum(row, "status", ["pending", "fired", "cancelled"]),
      target_type: this.readTargetType(row),
      target_id: readOptionalString(row, "target_id") ?? null,
      created_at: readRequiredString(row, "created_at"),
      updated_at: readRequiredString(row, "updated_at"),
    };
  }

  private readTargetType(row: SqliteRow): ReminderContract["target_type"] {
    const value = readOptionalString(row, "target_type");
    if (value === null || value === undefined) return null;
    if (value === "task" || value === "event" || value === "note") {
      return value;
    }
    throw new Error("Reminder target_type in SQLite is invalid.");
  }
}
