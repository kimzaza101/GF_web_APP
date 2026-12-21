import { Injectable, computed, effect, inject, signal } from "@angular/core";
import { Capacitor, registerPlugin } from "@capacitor/core";
import { App } from "@capacitor/app";
import {
  ApiRoutes,
  PhoneCalendarPendingSchema,
  PhoneCalendarViewSchema,
  boundPhoneCalendarUpload,
  phoneCalendarRange,
  type PhoneCalendarView,
} from "@secretary/contracts";
import { ApiClientService } from "./api-client.service";
import { AuthService } from "./auth.service";
import { DeviceReadCacheService } from "./device-read-cache.service";
import { DeviceSessionService } from "./device-session.service";
import { DeviceCalendarService } from "./device-calendar.service";
import { parseDeviceAllDay } from "./device-all-day";

const endpoint = `${ApiRoutes.systemData}/events/phone-calendar`;
const native = registerPlugin<{
  allDay(range: { start: number; end: number }): Promise<unknown>;
}>("DeviceCalendar");

@Injectable({ providedIn: "root" })
export class PhoneCalendarService {
  private readonly api = inject(ApiClientService);
  private readonly auth = inject(AuthService);
  private readonly sessions = inject(DeviceSessionService);
  private readonly cache = inject(DeviceReadCacheService);
  private readonly deviceCalendar = inject(DeviceCalendarService);
  private readonly owner = computed(() => this.auth.user()?.id ?? null);
  readonly native = Capacitor.getPlatform() === "android";
  readonly available = this.api.usesLocalBusinessData;
  readonly view = signal<PhoneCalendarView | null>(null);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly revision = signal(0);
  private generation = 0;
  private rangeGeneration = 0;
  private month: string | null = null;
  private deviceId: string | undefined;
  private started = false;
  private polling = false;
  private viewing = false;
  private requested = new Map<string, number>();
  private consumerActive = false;

  constructor() {
    effect(() => {
      this.owner();
      this.sessions.paired();
      this.reset();
      if (this.started && this.native) void this.poll();
    });
    this.cache.onReset(() => this.reset());
  }
  private reset() {
    this.generation++;
    this.rangeGeneration++;
    this.view.set(null);
    this.month = null;
    this.deviceId = undefined;
    this.requested.clear();
    this.error.set(null);
    this.consumerActive = false;
  }
  start(): void {
    if (this.started || !this.available) return;
    this.started = true;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      if (this.native) void this.poll();
      else if (this.month && this.consumerActive) void this.load(this.month);
    };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    if (this.native)
      void App.addListener("appStateChange", ({ isActive }) => {
        if (isActive) refresh();
      }).catch(() => undefined);
    window.setInterval(refresh, 30_000);
    refresh();
  }
  setActive(active: boolean): void {
    this.consumerActive = active;
  }
  async selectSource(id: string): Promise<void> {
    this.deviceId = id || undefined;
    this.rangeGeneration++;
    if (this.month) await this.load(this.month, true);
  }

  async load(month: string, requestFresh = false): Promise<void> {
    if (this.native || !this.available) return;
    phoneCalendarRange(month);
    if (this.month !== month) {
      this.month = month;
      this.rangeGeneration++;
      this.view.set(null);
    }
    const current = this.rangeGeneration;
    const generation = this.generation;
    const owner = this.owner();
    if (this.viewing) {
      if (requestFresh)
        this.requested.delete(`${month}:${this.deviceId ?? ""}`);
      return;
    }
    this.viewing = true;
    this.busy.set(true);
    this.error.set(null);
    const valid = () =>
      generation === this.generation &&
      current === this.rangeGeneration &&
      owner === this.owner();
    try {
      const params = new URLSearchParams({ month });
      if (this.deviceId) params.set("device_id", this.deviceId);
      const view = PhoneCalendarViewSchema.parse(
        await this.api.requestLocal<unknown>(`${endpoint}?${params}`),
      );
      if (view.month !== month)
        throw new Error("ข้อมูลปฏิทินไม่ตรงเดือนที่เลือก กรุณาลองใหม่");
      if (!valid()) return;
      const changed =
        JSON.stringify(view.snapshot) !== JSON.stringify(this.view()?.snapshot);
      this.view.set(view);
      if (changed) this.revision.update((n) => n + 1);
      const key = `${month}:${this.deviceId ?? ""}`;
      const old =
        !view.snapshot ||
        Date.now() - Date.parse(view.snapshot.received_at) > 60000;
      if (
        !view.pending &&
        (requestFresh || old) &&
        Date.now() - (this.requested.get(key) ?? 0) > 120000
      ) {
        this.requested.set(key, Date.now());
        await this.api.requestLocal<unknown>(`${endpoint}/request`, {
          method: "POST",
          body: JSON.stringify({
            month,
            ...(this.deviceId ? { device_id: this.deviceId } : {}),
          }),
        });
        if (!valid()) return;
        this.view.set({ ...view, pending: true });
      }
    } catch (error) {
      if (valid())
        this.error.set(
          error instanceof Error
            ? error.message
            : "โหลดปฏิทินจากมือถือไม่สำเร็จ",
        );
    } finally {
      this.viewing = false;
      this.busy.set(false);
      if (!valid() && this.month && this.owner() && this.consumerActive)
        void this.load(this.month);
    }
  }
  async refresh(): Promise<void> {
    if (!this.month) return;
    this.requested.delete(`${this.month}:${this.deviceId ?? ""}`);
    await this.load(this.month, true);
  }
  private async poll(): Promise<void> {
    if (
      this.polling ||
      !this.native ||
      !this.owner() ||
      !this.sessions.paired() ||
      document.visibilityState !== "visible"
    )
      return;
    const generation = this.generation;
    const owner = this.owner();
    const valid = () =>
      generation === this.generation &&
      owner === this.owner() &&
      this.sessions.paired() &&
      document.visibilityState === "visible";
    this.polling = true;
    try {
      const pending = PhoneCalendarPendingSchema.parse(
        await this.api.requestLocal<unknown>(`${endpoint}/pending`),
      );
      for (const request of pending.items) {
        if (!valid()) return;
        const items = parseDeviceAllDay(
          await native.allDay(phoneCalendarRange(request.month)),
        );
        if (!valid()) return;
        const upload = boundPhoneCalendarUpload({
          month: request.month,
          request_id: request.request_id,
          captured_at: new Date().toISOString(),
          calendar_name:
            this.deviceCalendar.selected()?.name.slice(0, 200) ?? null,
          truncated: false,
          items,
        });
        await this.api.requestLocal<unknown>(endpoint, {
          method: "POST",
          body: JSON.stringify(upload),
        });
        if (!valid()) return;
      }
    } catch {
      // Requests expire without changing the last successful snapshot. Background
      // refresh never opens a permission prompt or blocks the phone calendar.
    } finally {
      this.polling = false;
    }
  }
}
