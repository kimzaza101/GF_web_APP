import { Injectable, inject, signal } from "@angular/core";
import { Capacitor, registerPlugin } from "@capacitor/core";
import { App } from "@capacitor/app";
import { DeviceReadCacheService } from "./device-read-cache.service";
import { PhoneCalendarService } from "./phone-calendar.service";
import { effect } from "@angular/core";
import { parseDeviceAllDay, type DeviceAllDayItem } from "./device-all-day";
import {
  calendarSourceCategory,
  resolveCalendarQuestion,
  type DeviceCalendarSnapshot,
} from "@secretary/contracts";

const native = registerPlugin<{
  allDay(range: { start: number; end: number }): Promise<unknown>;
  addListener(event: "changed", callback: () => void): Promise<unknown>;
}>("DeviceCalendar");

@Injectable({ providedIn: "root" })
export class DeviceAllDayService {
  private readonly cache = inject(DeviceReadCacheService);
  readonly shared = inject(PhoneCalendarService);
  readonly available = Capacitor.getPlatform() === "android";
  readonly items = signal<DeviceAllDayItem[]>([]);
  readonly error = signal<string | null>(null);
  private generation = 0;
  private range: { start: number; end: number } | null = null;
  private started = false;
  private sessionGeneration = 0;

  constructor() {
    effect(() => {
      const view = this.shared.view();
      if (!this.available) this.items.set(view?.snapshot?.items ?? []);
    });
    this.cache.onReset(() => {
      this.sessionGeneration++;
      this.generation++;
      this.range = null;
      this.items.set([]);
      this.error.set(null);
    });
  }

  async captureForQuestion(
    text: string,
    timezone: string,
  ): Promise<DeviceCalendarSnapshot | undefined> {
    const query = resolveCalendarQuestion(text, new Date(), timezone);
    if (!query) return undefined;
    const generation = this.sessionGeneration;
    const base = {
      start_date: query.start_date,
      end_date_exclusive: query.end_date_exclusive,
      timezone,
      captured_at: new Date().toISOString(),
    };
    if (!this.available)
      return { ...base, status: "unavailable", truncated: false, items: [] };
    let result: DeviceCalendarSnapshot;
    try {
      // Independent read: asking in Chat must not change the Calendar page's month or cached display.
      const read = native.allDay({
        start: Date.parse(query.start_date + "T00:00:00Z"),
        end: Date.parse(query.end_date_exclusive + "T00:00:00Z"),
      });
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Calendar read timed out")),
          5000,
        );
      });
      const raw = await Promise.race([read, timeout]).finally(() =>
        clearTimeout(timer),
      );
      const items = parseDeviceAllDay(raw).filter(
        (item) =>
          item.start_date < query.end_date_exclusive &&
          item.end_date > query.start_date &&
          (query.category === "all" ||
            calendarSourceCategory(item.calendar) === query.category),
      );
      result = {
        ...base,
        captured_at: new Date().toISOString(),
        status: "complete",
        truncated: items.length > 100,
        items: items
          .slice(0, 100)
          .map(({ title, calendar, start_date, end_date }) => ({
            title,
            calendar,
            start_date,
            end_date,
          })),
      };
      // Leave room for the message and relay envelope under its 80 KiB request limit.
      while (
        new TextEncoder().encode(JSON.stringify(result)).byteLength >
          48 * 1024 &&
        result.items.length
      ) {
        result.items.pop();
        result.truncated = true;
      }
    } catch {
      result = { ...base, status: "unavailable", truncated: false, items: [] };
    }
    if (generation !== this.sessionGeneration)
      throw new Error("เซสชันเปลี่ยนระหว่างอ่านปฏิทิน กรุณาส่งใหม่");
    return result;
  }

  async load(startAt: string, endAt: string, month?: string): Promise<void> {
    if (!this.available) {
      this.shared.setActive(true);
      if (month) await this.shared.load(month);
      return;
    }
    const generation = ++this.generation;
    this.range = { start: Date.parse(startAt), end: Date.parse(endAt) };
    if (!this.started) {
      this.started = true;
      const refresh = () => {
        const range = this.range;
        if (range && document.visibilityState === "visible")
          void this.load(
            new Date(range.start).toISOString(),
            new Date(range.end).toISOString(),
          );
      };
      void native.addListener("changed", refresh).catch(() => undefined);
      void App.addListener("appStateChange", ({ isActive }) => {
        if (isActive) refresh();
      }).catch(() => undefined);
    }
    try {
      const items = parseDeviceAllDay(await native.allDay(this.range));
      if (generation !== this.generation) return;
      this.items.set(items);
      this.error.set(null);
    } catch (error) {
      if (generation !== this.generation) return;
      this.items.set([]);
      this.error.set(
        error instanceof Error
          ? error.message
          : "อ่านรายการทั้งวันจากมือถือไม่สำเร็จ",
      );
    }
  }
}
