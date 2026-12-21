import crypto from "node:crypto";
import { Inject, Injectable, Optional } from "@nestjs/common";
import { type Note } from "@secretary/contracts";
import { LocalDatabase } from "./database.js";
import {
  readNumber,
  readOptionalString,
  readRequiredString,
  type SqliteParameter,
  type SqliteRow,
} from "./sqlite-mapping.js";

@Injectable()
export class NotesRepository {
  private readonly db;

  constructor(
    @Optional()
    @Inject(LocalDatabase)
    localDatabase: LocalDatabase = LocalDatabase.getInstance(),
  ) {
    this.db = localDatabase.db;
  }

  public list(userId: string, limit: number = 50): Note[] {
    const sql = `
      SELECT id, user_id, title, content, version, created_at, updated_at
      FROM notes
      WHERE user_id = ?
      ORDER BY created_at DESC, id DESC
      LIMIT ?
    `;
    const rows = this.db.prepare(sql).all(userId, limit);
    return rows.map((r) => this.mapRow(r));
  }

  public getById(userId: string, id: string): Note | null {
    const row = this.db
      .prepare(
        "SELECT id, user_id, title, content, version, created_at, updated_at FROM notes WHERE id = ? AND user_id = ?",
      )
      .get(id, userId);
    return row ? this.mapRow(row) : null;
  }

  public listWriteTargets(userId: string) {
    return this.db
      .prepare("SELECT id, title, version FROM notes WHERE user_id = ?")
      .all(userId)
      .map((row) => ({
        id: readRequiredString(row, "id"),
        title: readOptionalString(row, "title") ?? "",
        version: readNumber(row, "version"),
      }));
  }

  public create(
    userId: string,
    data: {
      title?: string | null;
      content: string;
    },
  ): Note {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const version = 1;

    const stmt = this.db.prepare(`
      INSERT INTO notes (id, user_id, title, content, version, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(id, userId, data.title || null, data.content, version, now, now);

    return this.getById(userId, id)!;
  }

  public patch(
    userId: string,
    id: string,
    patch: {
      title?: string | null;
      content?: string;
    },
    expectedVersion?: number,
  ): Note | null {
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

    const info = this.db.prepare(sql).run(...params);
    if (info.changes === 0) {
      throw new Error("VERSION_CONFLICT");
    }

    return this.getById(userId, id);
  }

  public delete(userId: string, id: string): boolean {
    const info = this.db
      .prepare("DELETE FROM notes WHERE id = ? AND user_id = ?")
      .run(id, userId);
    return info.changes > 0;
  }

  public search(userId: string, query: string, limit: number = 20): Note[] {
    if (Array.from(query).length >= 3) {
      const phrase = `"${query.replaceAll('"', '""')}"`;
      const rows = this.db
        .prepare(
          `SELECT n.id, n.user_id, n.title, n.content, n.version, n.created_at, n.updated_at
           FROM notes_fts
           JOIN notes n ON n.id = notes_fts.id
           WHERE notes_fts MATCH ? AND n.user_id = ?
           ORDER BY n.updated_at DESC, n.id DESC
           LIMIT ?`,
        )
        .all(phrase, userId, limit);
      return rows.map((row) => this.mapRow(row));
    }

    const sql = `
      SELECT id, user_id, title, content, version, created_at, updated_at
      FROM notes
      WHERE user_id = ? AND (title LIKE ? OR content LIKE ?)
      ORDER BY updated_at DESC, id DESC
      LIMIT ?
    `;
    const pattern = `%${query}%`;
    const rows = this.db.prepare(sql).all(userId, pattern, pattern, limit);
    return rows.map((r) => this.mapRow(r));
  }

  public searchPage(
    userId: string,
    query: string,
    limit: number,
    cursor?: { updated_at: string; id: string },
  ): Note[] {
    const hasFtsQuery = Array.from(query).length >= 3;
    const conditions = [hasFtsQuery ? "n.user_id = ?" : "user_id = ?"];
    const params: SqliteParameter[] = [userId];
    let from = "notes";
    let matchClause = "";

    if (hasFtsQuery) {
      from = "notes_fts JOIN notes n ON n.id = notes_fts.id";
      conditions.push("notes_fts MATCH ?");
      params.push(`"${query.replaceAll('"', '""')}"`);
      matchClause = "n.";
    } else {
      const pattern = `%${query}%`;
      conditions.push("(title LIKE ? OR content LIKE ?)");
      params.push(pattern, pattern);
    }

    if (cursor) {
      conditions.push(
        `(${matchClause}updated_at < ? OR (${matchClause}updated_at = ? AND ${matchClause}id < ?))`,
      );
      params.push(cursor.updated_at, cursor.updated_at, cursor.id);
    }
    params.push(limit);

    const rows = this.db
      .prepare(
        `SELECT ${matchClause}id, ${matchClause}user_id, ${matchClause}title, ${matchClause}content,
                ${matchClause}version, ${matchClause}created_at, ${matchClause}updated_at
         FROM ${from}
         WHERE ${conditions.join(" AND ")}
         ORDER BY ${matchClause}updated_at DESC, ${matchClause}id DESC
         LIMIT ?`,
      )
      .all(...params);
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
