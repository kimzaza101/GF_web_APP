import { Injectable, inject } from "@angular/core";
import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { Router } from "@angular/router";

import { AuthService } from "./auth.service";
import { RUNTIME_CONFIG } from "./runtime-config";

@Injectable({ providedIn: "root" })
export class NativeAuthLifecycleService {
  private readonly auth = inject(AuthService);
  private readonly config = inject(RUNTIME_CONFIG);
  private readonly router = inject(Router);

  async initialize(): Promise<void> {
    if (!Capacitor.isNativePlatform()) return;

    const state = await App.getState();
    this.setRefreshState(state.isActive);
    await App.addListener("appStateChange", ({ isActive }) => {
      this.setRefreshState(isActive);
    });
    await App.addListener("appUrlOpen", ({ url }) => {
      this.handleAuthUrl(url);
    });
  }

  private setRefreshState(isActive: boolean): void {
    if (isActive) void this.auth.client.auth.startAutoRefresh();
    else void this.auth.client.auth.stopAutoRefresh();
  }

  private handleAuthUrl(value: string): void {
    try {
      const url = new URL(value);
      const redirect = new URL(this.config.nativeAuthRedirectUrl);
      if (
        url.protocol !== redirect.protocol ||
        url.hostname !== redirect.hostname ||
        url.pathname !== redirect.pathname
      ) {
        return;
      }
      void this.router.navigateByUrl(`/auth/callback${url.search}${url.hash}`);
    } catch {
      // Ignore application links that are not the configured Auth callback.
    }
  }
}
