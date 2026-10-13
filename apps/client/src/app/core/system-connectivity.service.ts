import { Injectable, inject, signal } from "@angular/core";

import { ApiClientService } from "./api-client.service";
import { RUNTIME_CONFIG } from "./runtime-config";
import {
  DIRECT_CONNECTIVITY_TIMEOUT_MS,
  probeSystemConnectivity,
  RELAY_CONNECTIVITY_TIMEOUT_MS,
  type SystemConnectivityState,
} from "./system-connectivity-probe";

@Injectable({ providedIn: "root" })
export class SystemConnectivityService {
  private readonly config = inject(RUNTIME_CONFIG);
  private readonly api = inject(ApiClientService);
  private activeCheck: Promise<void> | null = null;

  readonly state = signal<SystemConnectivityState>("checking");
  readonly checkedAt = signal<string | null>(null);

  check(): Promise<void> {
    if (!navigator.onLine) {
      this.state.set("offline");
      this.checkedAt.set(new Date().toISOString());
      return Promise.resolve();
    }
    if (this.activeCheck) return this.activeCheck;

    this.activeCheck = this.checkWithDeviceSession().finally(() => {
      this.activeCheck = null;
    });
    return this.activeCheck;
  }

  private async checkWithDeviceSession(): Promise<void> {
    try {
      if (!(await this.api.getLocalApiAccessToken())) {
        this.state.set("pairing-required");
        this.checkedAt.set(new Date().toISOString());
        return;
      }
    } catch {
      this.state.set("api-unreachable");
      this.checkedAt.set(new Date().toISOString());
      return;
    }

    await probeSystemConnectivity({
      apiBaseUrl: this.config.apiBaseUrl,
      isOnline: () => navigator.onLine,
      fetchImpl: this.config.remoteRelayEnabled
        ? (_url, init) => this.api.requestLocalResponse("/health", init)
        : fetch,
      timeoutMs: this.config.remoteRelayEnabled
        ? RELAY_CONNECTIVITY_TIMEOUT_MS
        : DIRECT_CONNECTIVITY_TIMEOUT_MS,
    }).then((result) => {
      this.state.set(result.state);
      this.checkedAt.set(result.checkedAt);
    });
  }
}
