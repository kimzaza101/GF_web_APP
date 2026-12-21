import { Injectable, inject, signal } from "@angular/core";
import {
  ApiRoutes,
  EventListResponseSchema,
  EventSchema,
  type Event,
  type EventCreate,
  type EventPatch,
} from "@secretary/contracts";

import { ApiClientService } from "./api-client.service";
import { DeviceCalendarService } from "./device-calendar.service";
import { DeviceReadCacheService } from "./device-read-cache.service";
import { ReadSupersededError } from "./device-read-cache";

@Injectable({ providedIn: "root" })
export class EventApiService {
  private readonly api = inject(ApiClientService);
  private readonly deviceCalendar = inject(DeviceCalendarService);
  private readonly cache = inject(DeviceReadCacheService);
  private readGeneration = 0;
  private range: { start_at: string; end_at: string } | null = null;

  readonly events = signal<Event[]>([]);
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

  async loadEvents(
    startAt: string,
    endAt: string,
    force = false,
  ): Promise<Event[]> {
    this.range = { start_at: startAt, end_at: endAt };
    this.nextCursor.set(null);
    return this.fetchEvents(undefined, force);
  }

  async loadMore(): Promise<Event[]> {
    if (!this.nextCursor() || !this.range) return [];
    return this.fetchEvents(this.nextCursor() ?? undefined);
  }

  async create(payload: EventCreate): Promise<Event> {
    this.readGeneration++;
    this.cache.invalidate("events");
    this.loading.set(true);
    this.error.set(null);
    try {
      const value = await this.api.requestBusinessData<unknown>(
        ApiRoutes.events,
        `${ApiRoutes.systemData}/events`,
        { method: "POST", body: JSON.stringify(payload) },
      );
      const created = EventSchema.parse(value);
      this.readGeneration++;
      this.cache.invalidate("events");
      this.events.update((items) => [...items, created].sort(compareEvents));
      this.deviceCalendar.schedule();
      return created;
    } catch (error) {
      this.error.set(errorMessage(error, "สร้างนัดหมายไม่สำเร็จ"));
      throw error;
    } finally {
      this.loading.set(false);
    }
  }

  async update(id: string, patch: EventPatch): Promise<Event> {
    this.readGeneration++;
    this.cache.invalidate("events");
    this.loading.set(true);
    this.error.set(null);
    try {
      const requestPatch =
        this.api.usesLocalBusinessData && patch.expected_version === undefined
          ? { ...patch, expected_version: await this.versionFor(id) }
          : patch;
      const value = await this.api.requestBusinessData<unknown>(
        `${ApiRoutes.events}/${id}`,
        `${ApiRoutes.systemData}/events/${id}`,
        { method: "PATCH", body: JSON.stringify(requestPatch) },
      );
      const updated = EventSchema.parse(value);
      this.readGeneration++;
      this.cache.invalidate("events");
      this.events.update((items) =>
        items
          .map((item) => (item.id === id ? updated : item))
          .sort(compareEvents),
      );
      this.deviceCalendar.schedule();
      return updated;
    } catch (error) {
      this.error.set(errorMessage(error, "แก้ไขนัดหมายไม่สำเร็จ"));
      throw error;
    } finally {
      this.loading.set(false);
    }
  }

  async delete(id: string): Promise<void> {
    this.readGeneration++;
    this.cache.invalidate("events");
    this.loading.set(true);
    this.error.set(null);
    try {
      await this.api.requestBusinessData<unknown>(
        `${ApiRoutes.events}/${id}`,
        `${ApiRoutes.systemData}/events/${id}`,
        { method: "DELETE" },
      );
      this.readGeneration++;
      this.cache.invalidate("events");
      this.events.update((items) => items.filter((item) => item.id !== id));
    } catch (error) {
      this.error.set(errorMessage(error, "ลบนัดหมายไม่สำเร็จ"));
      throw error;
    } finally {
      this.loading.set(false);
    }
  }

  clear(): void {
    this.events.set([]);
    this.nextCursor.set(null);
    this.range = null;
  }

  private async fetchEvents(cursor?: string, force = false): Promise<Event[]> {
    if (!this.range) return [];
    const generation = ++this.readGeneration;
    this.loading.set(true);
    this.error.set(null);
    try {
      const params = new URLSearchParams({
        start_at: this.range.start_at,
        end_at: this.range.end_at,
        limit: "100",
      });
      if (cursor) params.set("cursor", cursor);
      const query = params.toString();
      const parsed = await this.cache.read({
        key: `events:${query}`,
        force: force || Boolean(cursor),
        load: () =>
          this.api.requestBusinessData<unknown>(
            `${ApiRoutes.events}?${query}`,
            `${ApiRoutes.systemData}/events?${query}`,
          ),
        parse: (value) => EventListResponseSchema.parse(value),
        apply: (value) => {
          if (generation !== this.readGeneration) return;
          this.events.update((items) =>
            cursor
              ? [...items, ...value.items].sort(compareEvents)
              : value.items,
          );
          this.nextCursor.set(value.next_cursor);
          this.error.set(null);
        },
        onRefreshError: () => {
          if (generation === this.readGeneration)
            this.error.set(
              "แสดงปฏิทินที่เก็บไว้ในเครื่อง อัปเดตล่าสุดไม่สำเร็จ",
            );
        },
      });
      return parsed.items;
    } catch (error) {
      if (
        generation === this.readGeneration &&
        !(error instanceof ReadSupersededError)
      )
        this.error.set(errorMessage(error, "โหลดปฏิทินไม่สำเร็จ"));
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
    this.cache.invalidate("events");
    this.deviceCalendar.schedule();
    if (!this.appliedConfirmationIds.has(confirmationId)) {
      this.appliedConfirmationIds.add(confirmationId);
      const parsed = EventSchema.safeParse(entity);
      if (parsed.success) {
        const updated = parsed.data;
        this.events.update((items) => {
          const withoutUpdated = items.filter((item) => item.id !== updated.id);
          return [...withoutUpdated, updated].sort(compareEvents);
        });
      }
    }
    if (this.range) {
      await this.fetchEvents().catch(() => undefined);
    }
  }

  private async versionFor(id: string): Promise<number> {
    const cached = this.events().find((item) => item.id === id);
    if (cached) return cached.version;
    const value = await this.api.requestBusinessData<unknown>(
      `${ApiRoutes.events}/${id}`,
      `${ApiRoutes.systemData}/events/${id}`,
    );
    return EventSchema.parse(value).version;
  }
}

function compareEvents(left: Event, right: Event): number {
  return (
    Date.parse(left.start_at) - Date.parse(right.start_at) ||
    left.id.localeCompare(right.id)
  );
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}
