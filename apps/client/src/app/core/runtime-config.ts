import { InjectionToken } from "@angular/core";

export interface RuntimeConfig {
  apiBaseUrl: string;
  supabaseUrl: string;
  supabasePublishableKey: string;
  webAuthRedirectUrl: string;
  nativeAuthRedirectUrl: string;
  systemDataBackend: "supabase" | "local";
  systemMemoryEnabled: boolean;
  systemFileStorageEnabled: boolean;
  systemDocumentRagEnabled: boolean;
  systemAudioEnabled: boolean;
  remoteRelayEnabled: boolean;
  publicSignupEnabled: boolean;
}

export const RUNTIME_CONFIG = new InjectionToken<RuntimeConfig>(
  "RUNTIME_CONFIG",
);
