import crypto from "node:crypto";
import { Inject, Injectable, Optional } from "@nestjs/common";
import {
  EventCategorySchema,
  type Event,
  type EventCategory,
} from "@secretary/contracts";
import { LocalDatabase } from "./database.js";
import {
  readNumber,
  readOptionalString,
  readRequiredString,
  type SqliteParameter,
  type SqliteRow,
} from "./sqlite-mapping.js";

@Injectable()
export class EventsRepository {
  private readonly db;

  constructor(
    @Optional()
    @Inject(LocalDatabase)
    localDatabase: LocalDatabase = LocalDatabase.getInstance(),
  ) {
    this.db = localDatabase.db;
  }

  public list(userId: string, startRange: string, endRange: string): Event[] {
    const sql = `
      SELECT id, user_id, title, category, description, start_at, end_at, location, version, created_at, updated_at
      FROM events
      WHERE user_id = ? AND start_at < ? AND (end_at IS NULL OR end_at > ?)
      ORDER BY start_at ASC, id ASC
    `;
    const rows = this.db.prepare(sql).all(userId, endRange, startRange);
    return rows.map((r) => this.mapRow(r));
  }

  public listPage(
    userId: string,
    startRange: string,
    endRange: string,
    limit: number,
    cursor?: { start_at: string; id: string },
  ): Event[] {
    const conditions = [
      "user_id = ?",
      "start_at < ?",
      "(end_at IS NULL OR end_at > ?)",
    ];
    const params: SqliteParameter[] = [userId, endRange, startRange];
    if (cursor) {
      conditions.push("(start_at > ? OR (start_at = ? AND id > ?))");
      params.push(cursor.start_at, cursor.start_at, cursor.id);
    }
    params.push(limit);

    const rows = this.db
      .prepare(
        `SELECT id, user_id, title, category, description, start_at, end_at, location, version, created_at, updated_at
         FROM events
         WHERE ${conditions.join(" AND ")}
         ORDER BY start_at ASC, id ASC
         LIMIT ?`,
      )
      .all(...params);
    return rows.map((row) => this.mapRow(row));
  }

  public getById(userId: string, id: string): Event | null {
    const row = this.db
      .prepare(
        "SELECT id, user_id, title, category, description, start_at, end_at, location, version, created_at, updated_at FROM events WHERE id = ? AND user_id = ?",
      )
      .get(id, userId);
    return row ? this.mapRow(row) : null;
  }

  public listWriteTargets(userId: string) {
    return this.db
      .prepare("SELECT id, title, version FROM events WHERE user_id = ?")
      .all(userId)
      .map((row) => ({
        id: readRequiredString(row, "id"),
        title: readRequiredString(row, "title"),
        version: readNumber(row, "version"),
      }));
  }

  public create(
    userId: string,
    data: {
      title: string;
      category?: EventCategory;
      description?: string | null;
      start_at: string;
      end_at: string | null;
      location?: string | null;
    },
  ): Event {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const version = 1;

    const stmt = this.db.prepare(`
      INSERT INTO events (id, user_id, title, category, description, start_at, end_at, location, version, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      id,
      userId,
      data.title,
      data.category ?? "appointment",
      data.description ?? null,
      data.start_at,
      data.end_at,
      data.location || null,
      version,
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
      category?: EventCategory;
      description?: string | null;
      start_at?: string;
      end_at?: string | null;
      location?: string | null;
    },
    expectedVersion?: number,
  ): Event | null {
    const existing = this.getById(userId, id);
    if (!existing) return null;

    if (expectedVersion !== undefined && existing.version !== expectedVersion) {
      throw new Error("VERSION_CONFLICT");
    }

    const startAt = patch.start_at ?? existing.start_at;
    const endAt = patch.end_at === undefined ? existing.end_at : patch.end_at;
    if (endAt && Date.parse(endAt) <= Date.parse(startAt)) {
      throw new Error("INVALID_EVENT_RANGE");
    }

    const updates: string[] = ["version = version + 1", "updated_at = ?"];
    const now = new Date().toISOString();
    const params: SqliteParameter[] = [now];

    if (patch.title !== undefined) {
      updates.push("title = ?");
      params.push(patch.title);
    }
    if (patch.category !== undefined) {
      updates.push("category = ?");
      params.push(patch.category);
    }
    if (patch.description !== undefined) {
      updates.push("description = ?");
      params.push(patch.description);
    }
    if (patch.start_at !== undefined) {
      updates.push("start_at = ?");
      params.push(patch.start_at);
    }
    if (patch.end_at !== undefined) {
      updates.push("end_at = ?");
      params.push(patch.end_at);
    }
    if (patch.location !== undefined) {
      updates.push("location = ?");
      params.push(patch.location);
    }

    params.push(id, userId);
    if (expectedVersion !== undefined) {
      params.push(expectedVersion);
    }

    const sql = `
      UPDATE events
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
      .prepare("DELETE FROM events WHERE id = ? AND user_id = ?")
      .run(id, userId);
    return info.changes > 0;
  }

  public getTodayEvents(
    userId: string,
    startOfDayUtc: string,
    endOfDayUtc: string,
    limit: number = 100,
  ): Event[] {
    if (!Number.isInteger(limit) || limit < 1 || limit > 101) {
      throw new Error("INVALID_LIMIT");
    }
    const sql = `
      SELECT id, user_id, title, category, description, start_at, end_at, location, version, created_at, updated_at
      FROM events
      WHERE user_id = ? AND start_at < ? AND (end_at IS NULL OR end_at > ?)
      ORDER BY start_at ASC
      LIMIT ?
    `;
    const rows = this.db
      .prepare(sql)
      .all(userId, endOfDayUtc, startOfDayUtc, limit);
    return rows.map((r) => this.mapRow(r));
  }

  private mapRow(r: SqliteRow): Event {
    return {
      id: readRequiredString(r, "id"),
      user_id: readRequiredString(r, "user_id"),
      title: readRequiredString(r, "title"),
      category: EventCategorySchema.parse(r.category),
      description: readOptionalString(r, "description"),
      start_at: readRequiredString(r, "start_at"),
      end_at: readOptionalString(r, "end_at"),
      location: readOptionalString(r, "location"),
      version: readNumber(r, "version"),
      created_at: readRequiredString(r, "created_at"),
      updated_at: readRequiredString(r, "updated_at"),
    };
  }
}
