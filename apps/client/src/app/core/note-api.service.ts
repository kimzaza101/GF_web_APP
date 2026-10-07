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

@Injectable({ providedIn: "root" })
export class NoteApiService {
  private readonly api = inject(ApiClientService);
  private searchQuery = "";
  private pageSize = 50;

  readonly notes = signal<Note[]>([]);
  readonly nextCursor = signal<string | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  async loadNotes(query = "", limit = 50): Promise<Note[]> {
    this.searchQuery = query.trim();
    this.pageSize = limit;
    this.nextCursor.set(null);
    return this.fetchNotes();
  }

  async loadMore(): Promise<Note[]> {
    if (!this.nextCursor()) return [];
    return this.fetchNotes(this.nextCursor() ?? undefined);
  }

  async create(payload: NoteCreate): Promise<Note> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const value = await this.api.request<unknown>(ApiRoutes.notes, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      const created = NoteSchema.parse(value);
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
    this.loading.set(true);
    this.error.set(null);
    try {
      const value = await this.api.request<unknown>(
        `${ApiRoutes.notes}/${id}`,
        {
          method: "PATCH",
          body: JSON.stringify(patch),
        },
      );
      const updated = NoteSchema.parse(value);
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
    this.loading.set(true);
    this.error.set(null);
    try {
      await this.api.request<unknown>(`${ApiRoutes.notes}/${id}`, {
        method: "DELETE",
      });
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

  private async fetchNotes(cursor?: string): Promise<Note[]> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const params = new URLSearchParams({ limit: String(this.pageSize) });
      if (this.searchQuery) params.set("query", this.searchQuery);
      if (cursor) params.set("cursor", cursor);
      const value = await this.api.request<unknown>(
        `${ApiRoutes.notes}?${params.toString()}`,
      );
      const parsed = NoteListResponseSchema.parse(value);
      this.notes.set(
        cursor ? [...this.notes(), ...parsed.items] : parsed.items,
      );
      this.nextCursor.set(parsed.next_cursor);
      return parsed.items;
    } catch (error) {
      this.error.set(errorMessage(error, "โหลดบันทึกไม่สำเร็จ"));
      throw error;
    } finally {
      this.loading.set(false);
    }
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
