import { InjectionToken } from "@angular/core";

export interface RuntimeConfig {
  apiBaseUrl: string;
  supabaseUrl: string;
  supabasePublishableKey: string;
  webAuthRedirectUrl: string;
  nativeAuthRedirectUrl: string;
}

export const RUNTIME_CONFIG = new InjectionToken<RuntimeConfig>(
  "RUNTIME_CONFIG",
);
