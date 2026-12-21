import { Injectable, computed, effect, inject, signal } from "@angular/core";
import {
  Capacitor,
  registerPlugin,
  type PluginListenerHandle,
} from "@capacitor/core";
import { App } from "@capacitor/app";
import {
  ApiRoutes,
  type DeviceCalendarData,
  type DeviceCalendarNative,
  type DeviceCalendarResult,
} from "@secretary/contracts";
import { syncDeviceCalendar } from "./device-calendar-sync";
import { ApiClientService } from "./api-client.service";
import { AuthService } from "./auth.service";
import { ProfileApiService } from "./profile-api.service";
import { DeviceReadCacheService } from "./device-read-cache.service";
import {
  getSecureItem,
  removeSecureItem,
  setSecureItem,
} from "./native-secure-storage";

interface Calendar {
  id: string;
  identity: string;
  name: string;
  account: string;
}
interface CalendarPlugin {
  calendars(): Promise<{ items: Calendar[] }>;
  read(options: {
    calendarId: string;
    identity: string;
    start: number;
    end: number;
    tracked: string[];
  }): Promise<{ items: DeviceCalendarNative[]; skipped: string[] }>;
  write(options: {
    calendarId: string;
    identity: string;
    ariaId: string;
    data: DeviceCalendarData;
    expected: DeviceCalendarNative | null;
    timezone: string;
  }): Promise<DeviceCalendarNative>;
  addListener(
    event: "changed",
    callback: () => void,
  ): Promise<PluginListenerHandle>;
}
const nativeCalendar = registerPlugin<CalendarPlugin>("DeviceCalendar");
const endpoint = `${ApiRoutes.systemData}/events/device-calendar`;
@Injectable({ providedIn: "root" })
export class DeviceCalendarService {
  private readonly api = inject(ApiClientService);
  private readonly auth = inject(AuthService);
  private readonly profile = inject(ProfileApiService);
  private readonly cache = inject(DeviceReadCacheService);
  // Relay verification may replace the User object while its identity stays
  // unchanged. Only a different owner may invalidate the native selection.
  private readonly ownerId = computed(() => this.auth.user()?.id ?? null);
  readonly available =
    Capacitor.getPlatform() === "android" && this.api.usesLocalBusinessData;
  readonly selected = signal<Calendar | null>(null);
  readonly choices = signal<Calendar[]>([]);
  readonly busy = signal(false);
  readonly choosing = signal(false);
  readonly error = signal<string | null>(null);
  readonly notice = signal("เชื่อมการเพิ่มและแก้นัดหมายกับปฏิทิน Android");
  readonly conflicts = signal<DeviceCalendarResult[]>([]);
  readonly revision = signal(0);
  private generation = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private started = false;
  private inFlight: Promise<void> | null = null;
  private selectionPending = false;
  private rerun = false;
  private lastManifest: string | null = null;

  constructor() {
    effect(() => {
      const owner = this.ownerId();
      const generation = ++this.generation;
      clearTimeout(this.timer);
      this.lastManifest = null;
      this.selected.set(null);
      this.choices.set([]);
      this.conflicts.set([]);
      this.error.set(null);
      this.notice.set("เชื่อมการเพิ่มและแก้นัดหมายกับปฏิทิน Android");
      if (owner && this.available) void this.restore(owner, generation);
    });
  }

  start(): void {
    if (!this.available || this.started) return;
    this.started = true;
    void nativeCalendar
      .addListener("changed", () => this.schedule())
      .catch(() => undefined);
    void App.addListener("appStateChange", ({ isActive }) => {
      if (isActive) this.schedule();
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") this.schedule();
    });
    window.addEventListener("online", () => this.schedule());
    window.setInterval(() => {
      if (document.visibilityState === "visible") this.schedule();
    }, 60_000);
  }

  async loadChoices(): Promise<void> {
    if (this.busy() || this.choosing()) return;
    const owner = this.ownerId();
    const generation = this.generation;
    if (!owner) return;
    this.choosing.set(true);
    this.error.set(null);
    try {
      const value = await nativeCalendar.calendars();
      if (!this.isCurrent(owner, generation)) return;
      this.choices.set(value.items);
      if (!value.items.length)
        this.error.set(
          "ไม่พบปฏิทินที่แก้ไขได้ เพิ่มบัญชีหรือปฏิทินในแอปปฏิทินของเครื่องก่อนครับ",
        );
    } catch (error) {
      if (this.isCurrent(owner, generation)) this.fail(error);
    } finally {
      this.choosing.set(false);
    }
  }

  async connect(id: string): Promise<void> {
    const choice = this.choices().find((c) => c.id === id);
    const owner = this.ownerId();
    if (!owner || !choice || this.busy()) return;
    const generation = ++this.generation;
    this.selectionPending = true;
    this.busy.set(true);
    this.error.set(null);
    try {
      await setSecureItem(this.key(owner), JSON.stringify(choice));
      if (!this.isCurrent(owner, generation)) return;
      this.lastManifest = null;
      this.selected.set(choice);
      this.choices.set([]);
      this.conflicts.set([]);
      this.selectionPending = false;
      this.busy.set(false);
      await this.sync();
    } catch (error) {
      if (this.isCurrent(owner, generation)) this.fail(error);
    } finally {
      this.selectionPending = false;
      if (!this.inFlight) this.busy.set(false);
      if (!this.isCurrent(owner, generation) && this.selected())
        this.schedule();
    }
  }

  async disconnect(): Promise<void> {
    if (this.busy()) return;
    const owner = this.ownerId();
    if (!owner) return;
    const generation = ++this.generation;
    this.selectionPending = true;
    this.busy.set(true);
    clearTimeout(this.timer);
    try {
      await removeSecureItem(this.key(owner));
      if (!this.isCurrent(owner, generation)) return;
      this.lastManifest = null;
      this.selected.set(null);
      this.conflicts.set([]);
      this.notice.set("หยุดซิงก์แล้ว นัดหมายทั้งสองฝั่งยังอยู่ตามเดิม");
      this.error.set(null);
    } catch (error) {
      if (this.isCurrent(owner, generation)) this.fail(error);
    } finally {
      this.selectionPending = false;
      this.busy.set(false);
      if (!this.isCurrent(owner, generation) && this.selected())
        this.schedule();
    }
  }

  schedule(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void this.sync();
    }, 1200);
  }

  sync(resolution?: {
    conflict: DeviceCalendarResult;
    side: "aria" | "device";
  }): Promise<void> {
    if (this.inFlight) {
      this.rerun = true;
      return this.inFlight;
    }
    if (
      this.selectionPending ||
      !this.selected() ||
      !this.ownerId() ||
      document.visibilityState === "hidden"
    )
      return Promise.resolve();
    const current = this.performSync(resolution);
    this.inFlight = current;
    void current.finally(() => {
      if (this.inFlight === current) {
        this.inFlight = null;
        if (this.rerun) {
          this.rerun = false;
          this.schedule();
        }
      }
    });
    return current;
  }

  private async performSync(resolution?: {
    conflict: DeviceCalendarResult;
    side: "aria" | "device";
  }): Promise<void> {
    const calendar = this.selected()!;
    const generation = this.generation;
    const owner = this.ownerId()!;
    const assertCurrent = () => {
      if (
        !this.isCurrent(owner, generation) ||
        this.selected()?.id !== calendar.id ||
        this.selected()?.identity !== calendar.identity
      )
        throw new Error("บัญชีหรือปฏิทินเปลี่ยนแล้ว กรุณาซิงก์ใหม่");
    };
    this.busy.set(true);
    this.error.set(null);
    let touched = false;
    try {
      const start = Date.now() - 30 * 86400000;
      const end = Date.now() + 365 * 86400000;
      const result = await syncDeviceCalendar({
        calendarId: `${calendar.id}.${calendar.identity}`,
        manifest: async (cursor) => {
          const params = new URLSearchParams({
            calendar_id: `${calendar.id}.${calendar.identity}`,
            start_at: new Date(start).toISOString(),
            end_at: new Date(end).toISOString(),
          });
          if (cursor) params.set("cursor", cursor);
          return this.api.requestLocal<unknown>(`${endpoint}?${params}`);
        },
        read: (tracked) =>
          nativeCalendar.read({
            calendarId: calendar.id,
            identity: calendar.identity,
            start,
            end,
            tracked,
          }),
        post: (input) => {
          // A transport failure may happen after the server transaction commits.
          // Refresh the read replica even when its acknowledgement is lost.
          touched = true;
          return this.api.requestLocal<unknown>(endpoint, {
            method: "POST",
            body: JSON.stringify(input),
          });
        },
        write: (result, expected) =>
          nativeCalendar.write({
            calendarId: calendar.id,
            identity: calendar.identity,
            ariaId: result.event_id,
            data: result.aria!,
            expected,
            timezone: this.profile.profile()?.timezone ?? "Asia/Bangkok",
          }),
        assertCurrent,
        touched: () => {
          touched = true;
        },
        manifestObserved: (signature) => {
          if (signature !== this.lastManifest) touched = true;
          this.lastManifest = signature;
        },
        resolution,
      });
      assertCurrent();
      this.conflicts.set(result.conflicts);
      const time = new Intl.DateTimeFormat("th-TH", {
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date());
      this.notice.set(
        `ซิงก์ล่าสุด ${time}${result.missing ? ` · ${result.missing} คู่มีรายการถูกลบ จึงไม่สร้างกลับ` : ""}${result.skipped ? ` · ข้าม ${result.skipped} รายการทั้งวัน นัดซ้ำ หรือรูปแบบที่ยังไม่รองรับ` : ""}`,
      );
    } catch (error) {
      if (this.isCurrent(owner, generation)) this.fail(error);
    } finally {
      this.busy.set(false);
      // Refresh the month even after a partial run: successful items are durable.
      if (touched && this.isCurrent(owner, generation)) {
        this.cache.invalidate("events");
        this.revision.update((n) => n + 1);
      }
    }
  }

  private key(owner: string): string {
    return `device-calendar-v1:${owner}`;
  }
  private isCurrent(owner: string, generation: number): boolean {
    return generation === this.generation && this.ownerId() === owner;
  }
  private async restore(owner: string, generation: number): Promise<void> {
    try {
      const raw = await getSecureItem(this.key(owner));
      const value = raw ? (JSON.parse(raw) as Calendar) : null;
      if (
        !this.isCurrent(owner, generation) ||
        !value ||
        !/^\d{1,18}$/.test(value.id) ||
        !/^[a-f0-9]{64}$/.test(value.identity)
      )
        return;
      this.selected.set(value);
      this.schedule();
    } catch (error) {
      if (this.isCurrent(owner, generation)) this.fail(error);
    }
  }
  private fail(error: unknown): void {
    this.error.set(
      error instanceof Error
        ? error.message
        : "ซิงก์ปฏิทินไม่สำเร็จ กรุณาลองใหม่",
    );
  }
}
