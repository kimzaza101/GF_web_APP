import crypto from "node:crypto";
import { Injectable } from "@nestjs/common";
import { type Note } from "@secretary/contracts";
import { PostgresDatabase } from "./postgres-database.js";
import {
  readNumber,
  readOptionalString,
  readRequiredString,
  type SqlParameter,
  type SqliteRow,
} from "./sqlite-mapping.js";

@Injectable()
export class NotesRepository {
  private readonly db = PostgresDatabase.getInstance();

  public async list(userId: string, limit: number = 50): Promise<Note[]> {
    const sql = `
      SELECT id, user_id, title, content, version, created_at, updated_at
      FROM notes
      WHERE user_id = ?
      ORDER BY created_at DESC, id DESC
      LIMIT ?
    `;
    const rows = await this.db.all(sql, [userId, limit]);
    return rows.map((r) => this.mapRow(r));
  }

  public async getById(userId: string, id: string): Promise<Note | null> {
    const row = await this.db.get(
      "SELECT id, user_id, title, content, version, created_at, updated_at FROM notes WHERE id = ? AND user_id = ?",
      [id, userId],
    );
    return row ? this.mapRow(row) : null;
  }

  public async create(
    userId: string,
    data: {
      title?: string | null;
      content: string;
    },
  ): Promise<Note> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const version = 1;

    await this.db.run(
      `
      INSERT INTO notes (id, user_id, title, content, version, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `,
      [id, userId, data.title || null, data.content, version, now, now],
    );

    return (await this.getById(userId, id))!;
  }

  public async patch(
    userId: string,
    id: string,
    patch: {
      title?: string | null;
      content?: string;
    },
    expectedVersion?: number,
  ): Promise<Note | null> {
    const existing = await this.getById(userId, id);
    if (!existing) return null;

    if (expectedVersion !== undefined && existing.version !== expectedVersion) {
      throw new Error("VERSION_CONFLICT");
    }

    const updates: string[] = ["version = version + 1", "updated_at = ?"];
    const now = new Date().toISOString();
    const params: SqlParameter[] = [now];

    if (patch.title !== undefined) {
      updates.push("title = ?");
      params.push(patch.title);
    }
    if (patch.content !== undefined) {
      updates.push("content = ?");
      params.push(patch.content);
    }

    params.push(id, userId);
    if (expectedVersion !== undefined) {
      params.push(expectedVersion);
    }

    const sql = `
      UPDATE notes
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
      "DELETE FROM notes WHERE id = ? AND user_id = ?",
      [id, userId],
    );
    return info > 0;
  }

  public async search(
    userId: string,
    query: string,
    limit: number = 20,
  ): Promise<Note[]> {
    return this.searchPage(userId, query, limit);
  }

  public async searchPage(
    userId: string,
    query: string,
    limit: number,
    cursor?: { updated_at: string; id: string },
  ): Promise<Note[]> {
    // Case-insensitive substring match; pg_trgm indexes replace the FTS5 table.
    const pattern = `%${query.replace(/[\\%_]/gu, (char) => `\\${char}`)}%`;
    const conditions = [
      "user_id = ?",
      "(title ILIKE ? ESCAPE '\\' OR content ILIKE ? ESCAPE '\\')",
    ];
    const params: SqlParameter[] = [userId, pattern, pattern];
    if (cursor) {
      conditions.push("(updated_at < ? OR (updated_at = ? AND id < ?))");
      params.push(cursor.updated_at, cursor.updated_at, cursor.id);
    }
    params.push(limit);

    const rows = await this.db.all(
      `SELECT id, user_id, title, content, version, created_at, updated_at
         FROM notes
         WHERE ${conditions.join(" AND ")}
         ORDER BY updated_at DESC, id DESC
         LIMIT ?`,
      params,
    );
    return rows.map((row) => this.mapRow(row));
  }

  private mapRow(r: SqliteRow): Note {
    return {
      id: readRequiredString(r, "id"),
      user_id: readRequiredString(r, "user_id"),
      title: readOptionalString(r, "title"),
      content: readRequiredString(r, "content"),
      version: readNumber(r, "version"),
      created_at: readRequiredString(r, "created_at"),
      updated_at: readRequiredString(r, "updated_at"),
    };
  }
}
