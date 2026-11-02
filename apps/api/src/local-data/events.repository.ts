import crypto from "node:crypto";
import { Injectable } from "@nestjs/common";
import { type Event } from "@secretary/contracts";
import { PostgresDatabase } from "./postgres-database.js";
import {
  readNumber,
  readOptionalString,
  readRequiredString,
  type SqlParameter,
  type SqliteRow,
} from "./sqlite-mapping.js";

@Injectable()
export class EventsRepository {
  private readonly db = PostgresDatabase.getInstance();

  public async list(
    userId: string,
    startRange: string,
    endRange: string,
  ): Promise<Event[]> {
    const sql = `
      SELECT id, user_id, title, description, start_at, end_at, location, version, created_at, updated_at
      FROM events
      WHERE user_id = ? AND start_at < ? AND (end_at IS NULL OR end_at > ?)
      ORDER BY start_at ASC, id ASC
    `;
    const rows = await this.db.all(sql, [userId, endRange, startRange]);
    return rows.map((r) => this.mapRow(r));
  }

  public async listPage(
    userId: string,
    startRange: string,
    endRange: string,
    limit: number,
    cursor?: { start_at: string; id: string },
  ): Promise<Event[]> {
    const conditions = [
      "user_id = ?",
      "start_at < ?",
      "(end_at IS NULL OR end_at > ?)",
    ];
    const params: SqlParameter[] = [userId, endRange, startRange];
    if (cursor) {
      conditions.push("(start_at > ? OR (start_at = ? AND id > ?))");
      params.push(cursor.start_at, cursor.start_at, cursor.id);
    }
    params.push(limit);

    const rows = await this.db.all(
      `SELECT id, user_id, title, description, start_at, end_at, location, version, created_at, updated_at
         FROM events
         WHERE ${conditions.join(" AND ")}
         ORDER BY start_at ASC, id ASC
         LIMIT ?`,
      params,
    );
    return rows.map((row) => this.mapRow(row));
  }

  public async getById(userId: string, id: string): Promise<Event | null> {
    const row = await this.db.get(
      "SELECT id, user_id, title, description, start_at, end_at, location, version, created_at, updated_at FROM events WHERE id = ? AND user_id = ?",
      [id, userId],
    );
    return row ? this.mapRow(row) : null;
  }

  public async create(
    userId: string,
    data: {
      title: string;
      description?: string | null;
      start_at: string;
      end_at: string | null;
      location?: string | null;
    },
  ): Promise<Event> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const version = 1;

    await this.db.run(
      `
      INSERT INTO events (id, user_id, title, description, start_at, end_at, location, version, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      [
        id,
        userId,
        data.title,
        data.description ?? null,
        data.start_at,
        data.end_at,
        data.location || null,
        version,
        now,
        now,
      ],
    );

    return (await this.getById(userId, id))!;
  }

  public async patch(
    userId: string,
    id: string,
    patch: {
      title?: string;
      description?: string | null;
      start_at?: string;
      end_at?: string | null;
      location?: string | null;
    },
    expectedVersion?: number,
  ): Promise<Event | null> {
    const existing = await this.getById(userId, id);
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
    const params: SqlParameter[] = [now];

    if (patch.title !== undefined) {
      updates.push("title = ?");
      params.push(patch.title);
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

    const info = await this.db.run(sql, params);
    if (info === 0) {
      throw new Error("VERSION_CONFLICT");
    }

    return await this.getById(userId, id);
  }

  public async delete(userId: string, id: string): Promise<boolean> {
    const info = await this.db.run(
      "DELETE FROM events WHERE id = ? AND user_id = ?",
      [id, userId],
    );
    return info > 0;
  }

  public async getTodayEvents(
    userId: string,
    startOfDayUtc: string,
    endOfDayUtc: string,
    limit: number = 100,
  ): Promise<Event[]> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 101) {
      throw new Error("INVALID_LIMIT");
    }
    const sql = `
      SELECT id, user_id, title, description, start_at, end_at, location, version, created_at, updated_at
      FROM events
      WHERE user_id = ? AND start_at < ? AND (end_at IS NULL OR end_at > ?)
      ORDER BY start_at ASC
      LIMIT ?
    `;
    const rows = await this.db.all(sql, [
      userId,
      endOfDayUtc,
      startOfDayUtc,
      limit,
    ]);
    return rows.map((r) => this.mapRow(r));
  }

  private mapRow(r: SqliteRow): Event {
    return {
      id: readRequiredString(r, "id"),
      user_id: readRequiredString(r, "user_id"),
      title: readRequiredString(r, "title"),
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
