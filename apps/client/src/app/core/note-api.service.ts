import { Injectable, inject, signal } from "@angular/core";
import {
  ApiRoutes,
  NoteListResponseSchema,
  NoteSchema,
  type Note,
  type NoteCreate,
  type NotePatch,
} from "@secretary/contracts";

import { ApiClientService } from "./api-client.service";
import { DeviceReadCacheService } from "./device-read-cache.service";
import { ReadSupersededError } from "./device-read-cache";

@Injectable({ providedIn: "root" })
export class NoteApiService {
  private readonly api = inject(ApiClientService);
  private readonly cache = inject(DeviceReadCacheService);
  private readGeneration = 0;
  private searchQuery = "";
  private pageSize = 50;

  readonly notes = signal<Note[]>([]);
  readonly nextCursor = signal<string | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  constructor() {
    this.cache.onReset(() => {
      this.readGeneration++;
      this.clear();
      this.error.set(null);
      this.loading.set(false);
      this.appliedConfirmationIds.clear();
    });
  }

  async loadNotes(query = "", limit = 50, force = false): Promise<Note[]> {
    this.searchQuery = query.trim();
    this.pageSize = limit;
    this.nextCursor.set(null);
    return this.fetchNotes(undefined, force);
  }

  async loadMore(): Promise<Note[]> {
    if (!this.nextCursor()) return [];
    return this.fetchNotes(this.nextCursor() ?? undefined);
  }

  async create(payload: NoteCreate): Promise<Note> {
    this.readGeneration++;
    this.cache.invalidate("notes");
    this.loading.set(true);
    this.error.set(null);
    try {
      const value = await this.api.requestBusinessData<unknown>(
        ApiRoutes.notes,
        `${ApiRoutes.systemData}/notes`,
        { method: "POST", body: JSON.stringify(payload) },
      );
      const created = NoteSchema.parse(value);
      this.readGeneration++;
      this.cache.invalidate("notes");
      if (!this.searchQuery || matchesQuery(created, this.searchQuery)) {
        this.notes.update((items) => [created, ...items]);
      }
      return created;
    } catch (error) {
      this.error.set(errorMessage(error, "สร้างบันทึกไม่สำเร็จ"));
      throw error;
    } finally {
      this.loading.set(false);
    }
  }

  async update(id: string, patch: NotePatch): Promise<Note> {
    this.readGeneration++;
    this.cache.invalidate("notes");
    this.loading.set(true);
    this.error.set(null);
    try {
      const requestPatch =
        this.api.usesLocalBusinessData && patch.expected_version === undefined
          ? { ...patch, expected_version: await this.versionFor(id) }
          : patch;
      const value = await this.api.requestBusinessData<unknown>(
        `${ApiRoutes.notes}/${id}`,
        `${ApiRoutes.systemData}/notes/${id}`,
        { method: "PATCH", body: JSON.stringify(requestPatch) },
      );
      const updated = NoteSchema.parse(value);
      this.readGeneration++;
      this.cache.invalidate("notes");
      this.notes.update((items) => {
        const withoutUpdated = items.filter((item) => item.id !== id);
        return !this.searchQuery || matchesQuery(updated, this.searchQuery)
          ? [updated, ...withoutUpdated]
          : withoutUpdated;
      });
      return updated;
    } catch (error) {
      this.error.set(errorMessage(error, "แก้ไขบันทึกไม่สำเร็จ"));
      throw error;
    } finally {
      this.loading.set(false);
    }
  }

  async delete(id: string): Promise<void> {
    this.readGeneration++;
    this.cache.invalidate("notes");
    this.loading.set(true);
    this.error.set(null);
    try {
      await this.api.requestBusinessData<unknown>(
        `${ApiRoutes.notes}/${id}`,
        `${ApiRoutes.systemData}/notes/${id}`,
        { method: "DELETE" },
      );
      this.readGeneration++;
      this.cache.invalidate("notes");
      this.notes.update((items) => items.filter((item) => item.id !== id));
    } catch (error) {
      this.error.set(errorMessage(error, "ลบบันทึกไม่สำเร็จ"));
      throw error;
    } finally {
      this.loading.set(false);
    }
  }

  clear(): void {
    this.notes.set([]);
    this.nextCursor.set(null);
    this.searchQuery = "";
  }

  private async fetchNotes(cursor?: string, force = false): Promise<Note[]> {
    const generation = ++this.readGeneration;
    this.loading.set(true);
    this.error.set(null);
    try {
      const params = new URLSearchParams({ limit: String(this.pageSize) });
      if (this.searchQuery) params.set("query", this.searchQuery);
      if (cursor) params.set("cursor", cursor);
      const query = params.toString();
      const parsed = await this.cache.read({
        key: `notes:${query}`,
        force: force || Boolean(cursor),
        load: () =>
          this.api.requestBusinessData<unknown>(
            `${ApiRoutes.notes}?${query}`,
            `${ApiRoutes.systemData}/notes?${query}`,
          ),
        parse: (value) => NoteListResponseSchema.parse(value),
        apply: (value) => {
          if (generation !== this.readGeneration) return;
          this.notes.set(
            cursor ? [...this.notes(), ...value.items] : value.items,
          );
          this.nextCursor.set(value.next_cursor);
          this.error.set(null);
        },
        onRefreshError: () => {
          if (generation === this.readGeneration)
            this.error.set(
              "แสดงบันทึกที่เก็บไว้ในเครื่อง อัปเดตล่าสุดไม่สำเร็จ",
            );
        },
      });
      return parsed.items;
    } catch (error) {
      if (
        generation === this.readGeneration &&
        !(error instanceof ReadSupersededError)
      )
        this.error.set(errorMessage(error, "โหลดบันทึกไม่สำเร็จ"));
      throw error;
    } finally {
      if (generation === this.readGeneration) this.loading.set(false);
    }
  }

  private readonly appliedConfirmationIds = new Set<string>();

  async refreshAfterConfirmedWrite(
    confirmationId: string,
    entity?: unknown,
  ): Promise<void> {
    this.readGeneration++;
    this.cache.invalidate("notes");
    if (!this.appliedConfirmationIds.has(confirmationId)) {
      this.appliedConfirmationIds.add(confirmationId);
      const parsed = NoteSchema.safeParse(entity);
      if (parsed.success) {
        const updated = parsed.data;
        this.notes.update((items) => {
          const withoutUpdated = items.filter((item) => item.id !== updated.id);
          return !this.searchQuery || matchesQuery(updated, this.searchQuery)
            ? [updated, ...withoutUpdated]
            : withoutUpdated;
        });
      }
    }
    await this.loadNotes(this.searchQuery, this.pageSize).catch(
      () => undefined,
    );
  }

  private async versionFor(id: string): Promise<number> {
    const cached = this.notes().find((item) => item.id === id);
    if (cached) return cached.version;
    const value = await this.api.requestBusinessData<unknown>(
      `${ApiRoutes.notes}/${id}`,
      `${ApiRoutes.systemData}/notes/${id}`,
    );
    return NoteSchema.parse(value).version;
  }
}

function matchesQuery(note: Note, query: string): boolean {
  const normalized = query.toLocaleLowerCase();
  return `${note.title ?? ""}\n${note.content}`
    .toLocaleLowerCase()
    .includes(normalized);
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}
