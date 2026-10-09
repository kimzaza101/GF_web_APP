import crypto from "node:crypto";
import { Injectable } from "@nestjs/common";
import { LocalDatabase } from "./database.js";
import {
  readEnum,
  readOptionalString,
  readRequiredString,
  type SqliteParameter,
  type SqliteRow,
} from "./sqlite-mapping.js";

export interface Reminder {
  id: string;
  user_id: string;
  title: string;
  remind_at: string;
  status: "pending" | "fired" | "cancelled";
  target_type?: string | null;
  target_id?: string | null;
  created_at: string;
  updated_at: string;
}

@Injectable()
export class RemindersRepository {
  private readonly db = LocalDatabase.getInstance().db;

  public create(
    userId: string,
    data: {
      title: string;
      remind_at: string;
      target_type?: string | null;
      target_id?: string | null;
    },
  ): Reminder {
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

  public list(userId: string, status?: "pending" | "fired" | "cancelled"): Reminder[] {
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
    `;
    const rows = this.db.prepare(sql).all(...params);
    return rows.map((r) => this.mapRow(r));
  }

  public listDue(userId: string, asOfTime: string): Reminder[] {
    const sql = `
      SELECT id, user_id, title, remind_at, status, target_type, target_id, created_at, updated_at
      FROM reminders
      WHERE user_id = ? AND status = 'pending' AND remind_at <= ?
      ORDER BY remind_at ASC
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
      target_type: readOptionalString(row, "target_type"),
      target_id: readOptionalString(row, "target_id"),
      created_at: readRequiredString(row, "created_at"),
      updated_at: readRequiredString(row, "updated_at"),
    };
  }
}
