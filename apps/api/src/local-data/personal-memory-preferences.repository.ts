import { Injectable } from "@nestjs/common";
import type {
  PersonalMemoryPreferences,
  PersonalMemoryPreferencesUpdate,
} from "@secretary/contracts";
import { LocalDatabase } from "./database.js";

interface RawPreferences {
  search_enabled: number;
  automatic_capture_enabled: number;
  updated_at: string;
}

@Injectable()
export class PersonalMemoryPreferencesRepository {
  private readonly db = LocalDatabase.getInstance().db;

  get(ownerId: string): PersonalMemoryPreferences {
    const row = this.db
      .prepare(
        `SELECT search_enabled, automatic_capture_enabled, updated_at
         FROM memory_preferences WHERE owner_id = ?`,
      )
      .get(ownerId) as RawPreferences | undefined;
    const searchAvailable =
      process.env.LOCAL_MEMORY_ENABLED === "true" &&
      process.env.LOCAL_VECTOR_MEMORY_ENABLED === "true" &&
      Boolean(process.env.LOCAL_MEMORY_EMBEDDING_MODEL_KEY?.trim());
    return {
      search_enabled: row?.search_enabled === 1,
      automatic_capture_enabled: row?.automatic_capture_enabled === 1,
      search_available: searchAvailable,
      automatic_capture_available:
        searchAvailable &&
        process.env.LOCAL_MEMORY_AUTO_STORE_ENABLED === "true",
      updated_at: row?.updated_at ?? null,
    };
  }

  update(
    ownerId: string,
    patch: PersonalMemoryPreferencesUpdate,
  ): PersonalMemoryPreferences {
    const current = this.get(ownerId);
    if (patch.search_enabled === true && !current.search_available) {
      throw new Error("MEMORY_SEARCH_UNAVAILABLE");
    }
    if (
      patch.automatic_capture_enabled === true &&
      !current.automatic_capture_available
    ) {
      throw new Error("MEMORY_AUTO_CAPTURE_UNAVAILABLE");
    }
    const searchEnabled = patch.search_enabled ?? current.search_enabled;
    const automaticCaptureEnabled =
      patch.automatic_capture_enabled ?? current.automatic_capture_enabled;
    const updatedAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO memory_preferences
           (owner_id, search_enabled, automatic_capture_enabled, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(owner_id) DO UPDATE SET
           search_enabled = excluded.search_enabled,
           automatic_capture_enabled = excluded.automatic_capture_enabled,
           updated_at = excluded.updated_at`,
      )
      .run(
        ownerId,
        Number(searchEnabled),
        Number(automaticCaptureEnabled),
        updatedAt,
      );
    return this.get(ownerId);
  }
}
