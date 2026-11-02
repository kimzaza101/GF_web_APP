import { Injectable, inject, signal } from "@angular/core";

import { RUNTIME_CONFIG } from "./runtime-config";
import {
  type SystemConnectivityState,
  waitForSystemHealth,
} from "./system-connectivity-probe";

// Render Free sleeps after 15 idle minutes; re-check before trusting an older answer.
const AWAKE_TRUST_MS = 10 * 60 * 1000;

@Injectable({ providedIn: "root" })
export class SystemConnectivityService {
  private readonly config = inject(RUNTIME_CONFIG);
  private activeCheck: Promise<void> | null = null;
  private lastResponseAt = 0;

  readonly state = signal<SystemConnectivityState>("checking");
  readonly checkedAt = signal<string | null>(null);

  check(): Promise<void> {
    if (!navigator.onLine) {
      this.state.set("offline");
      this.checkedAt.set(new Date().toISOString());
      return Promise.resolve();
    }
    if (this.activeCheck) return this.activeCheck;

    this.activeCheck = waitForSystemHealth({
      apiBaseUrl: this.config.apiBaseUrl,
      isOnline: () => navigator.onLine,
      onWaiting: () => this.state.set("waking"),
    })
      .then((result) => {
        if (result.state === "online") this.markResponded();
        this.state.set(result.state);
        this.checkedAt.set(result.checkedAt);
      })
      .finally(() => {
        this.activeCheck = null;
      });
    return this.activeCheck;
  }

  /** Waits for a sleeping System to wake before a request; resolves at once when it answered recently. */
  async ensureAwake(): Promise<void> {
    if (Date.now() - this.lastResponseAt < AWAKE_TRUST_MS) return;
    await this.check();
    if (this.state() === "offline") {
      throw new Error("ออฟไลน์ — เชื่อมต่ออินเทอร์เน็ตก่อนแล้วลองใหม่");
    }
    if (this.state() !== "online") {
      throw new Error("ระบบยังไม่ตื่นภายใน 2 นาที — ลองใหม่อีกครั้ง");
    }
  }

  /** Any HTTP answer from the System proves it is awake. */
  markResponded(): void {
    this.lastResponseAt = Date.now();
  }

  /** A transport failure means the next request must wait for the System again. */
  markUnreachable(): void {
    this.lastResponseAt = 0;
  }
}
