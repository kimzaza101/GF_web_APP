import { Injectable } from "@nestjs/common";
import { type Profile } from "@secretary/contracts";
import { LocalDatabase } from "./database.js";
import { assertValidTimeSettings } from "./time-settings.js";
import {
  readOptionalString,
  readRequiredString,
  type SqliteParameter,
  type SqliteRow,
} from "./sqlite-mapping.js";

@Injectable()
export class ProfilesRepository {
  private readonly db = LocalDatabase.getInstance().db;

  public get(userId: string): Profile | null {
    const row = this.db
      .prepare(
        "SELECT id, display_name, avatar_url, timezone, locale, created_at, updated_at FROM profiles WHERE id = ?",
      )
      .get(userId);
    return row ? this.mapRow(row) : null;
  }

  public upsert(
    userId: string,
    data: {
      display_name?: string | null;
      avatar_url?: string | null;
      timezone?: string;
      locale?: string;
    },
  ): Profile {
    const existing = this.get(userId);
    const now = new Date().toISOString();

    if (existing) {
      this.patch(userId, data);
      return this.get(userId)!;
    }

    const timezone = data.timezone || "Asia/Bangkok";
    const locale = data.locale || "th-TH";
    assertValidTimeSettings(timezone, locale);

    const stmt = this.db.prepare(`
      INSERT INTO profiles (id, display_name, avatar_url, timezone, locale, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      userId,
      data.display_name ?? null,
      data.avatar_url ?? null,
      timezone,
      locale,
      now,
      now,
    );

    return this.get(userId)!;
  }

  public patch(
    userId: string,
    patch: {
      display_name?: string | null;
      avatar_url?: string | null;
      timezone?: string;
      locale?: string;
    },
  ): Profile | null {
    const existing = this.get(userId);
    if (!existing) return null;
    assertValidTimeSettings(
      patch.timezone ?? existing.timezone,
      patch.locale ?? existing.locale,
    );

    const updates: string[] = ["updated_at = ?"];
    const now = new Date().toISOString();
    const params: SqliteParameter[] = [now];

    if (patch.display_name !== undefined) {
      updates.push("display_name = ?");
      params.push(patch.display_name);
    }
    if (patch.avatar_url !== undefined) {
      updates.push("avatar_url = ?");
      params.push(patch.avatar_url);
    }
    if (patch.timezone !== undefined) {
      updates.push("timezone = ?");
      params.push(patch.timezone);
    }
    if (patch.locale !== undefined) {
      updates.push("locale = ?");
      params.push(patch.locale);
    }

    params.push(userId);

    const sql = `
      UPDATE profiles
      SET ${updates.join(", ")}
      WHERE id = ?
    `;

    this.db.prepare(sql).run(...params);
    return this.get(userId);
  }

  private mapRow(r: SqliteRow): Profile {
    return {
      id: readRequiredString(r, "id"),
      display_name: readOptionalString(r, "display_name"),
      avatar_url: readOptionalString(r, "avatar_url"),
      timezone: readRequiredString(r, "timezone"),
      locale: readRequiredString(r, "locale"),
      created_at: readRequiredString(r, "created_at"),
      updated_at: readRequiredString(r, "updated_at"),
    };
  }
}
