import { Injectable, computed, inject, signal } from "@angular/core";
import { Capacitor } from "@capacitor/core";
import { Preferences } from "@capacitor/preferences";
import {
  createClient,
  type Session,
  type SupportedStorage,
} from "@supabase/supabase-js";

import { RUNTIME_CONFIG } from "./runtime-config";

const preferencesStorage: SupportedStorage = {
  async getItem(key) {
    return (await Preferences.get({ key })).value;
  },
  async setItem(key, value) {
    await Preferences.set({ key, value });
  },
  async removeItem(key) {
    await Preferences.remove({ key });
  },
};

@Injectable({ providedIn: "root" })
export class AuthService {
  private readonly config = inject(RUNTIME_CONFIG);
  private readonly sessionState = signal<Session | null>(null);
  private readonly readyPromise: Promise<void>;
  readonly session = this.sessionState.asReadonly();
  readonly user = computed(() => this.sessionState()?.user ?? null);
  readonly isConfigured = computed(() =>
    Boolean(this.config.supabaseUrl && this.config.supabasePublishableKey),
  );

  readonly client = createClient(
    this.config.supabaseUrl || "http://127.0.0.1:54321",
    this.config.supabasePublishableKey || "missing-publishable-key",
    {
      auth: {
        ...(Capacitor.isNativePlatform()
          ? { storage: preferencesStorage }
          : {}),
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
        flowType: "pkce",
      },
    },
  );

  constructor() {
    this.client.auth.onAuthStateChange((_event, session) => {
      this.sessionState.set(session);
    });
    this.readyPromise = this.restoreSession();
  }

  async ready(): Promise<void> {
    await this.readyPromise;
  }

  async getAccessToken(): Promise<string | null> {
    await this.ready();
    const { data, error } = await this.client.auth.getSession();
    if (error) throw error;
    this.sessionState.set(data.session);
    return data.session?.access_token ?? null;
  }

  async getVerifiedUser() {
    await this.ready();
    if (!this.isConfigured()) return null;
    const { data, error } = await this.client.auth.getUser();
    if (error) {
      return null;
    }
    this.sessionState.update((session) =>
      session ? { ...session, user: data.user } : session,
    );
    return data.user;
  }

  async signIn(email: string, password: string): Promise<void> {
    this.assertConfigured();
    const { error } = await this.client.auth.signInWithPassword({
      email,
      password,
    });
    if (error) throw error;
  }

  async signUp(
    email: string,
    password: string,
    displayName: string,
  ): Promise<boolean> {
    this.assertConfigured();
    const redirectTo = Capacitor.isNativePlatform()
      ? this.config.nativeAuthRedirectUrl
      : this.config.webAuthRedirectUrl;
    const { data, error } = await this.client.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: redirectTo,
        data: { display_name: displayName.trim() },
      },
    });
    if (error) throw error;
    this.sessionState.set(data.session);
    return data.session !== null;
  }

  async sendPasswordReset(email: string): Promise<void> {
    this.assertConfigured();
    const redirectTo = Capacitor.isNativePlatform()
      ? this.config.nativeAuthRedirectUrl
      : this.config.webAuthRedirectUrl;
    const { error } = await this.client.auth.resetPasswordForEmail(email, {
      redirectTo,
    });
    if (error) throw error;
  }

  async updatePassword(password: string): Promise<void> {
    this.assertConfigured();
    const { error } = await this.client.auth.updateUser({ password });
    if (error) throw error;
  }

  async finishAuthCallback(
    code: string | null,
    hash: string | null,
  ): Promise<boolean> {
    this.assertConfigured();
    if (code) {
      const { data, error } =
        await this.client.auth.exchangeCodeForSession(code);
      if (error) throw error;
      this.sessionState.set(data.session);
      return true;
    }

    if (hash) {
      const values = new URLSearchParams(
        hash.startsWith("#") ? hash.slice(1) : hash,
      );
      const accessToken = values.get("access_token");
      const refreshToken = values.get("refresh_token");
      if (accessToken && refreshToken) {
        const { data, error } = await this.client.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        if (error) throw error;
        this.sessionState.set(data.session);
        return true;
      }
      const errorDescription = values.get("error_description");
      if (errorDescription) throw new Error("ลิงก์ยืนยันหมดอายุหรือไม่ถูกต้อง");
    }

    return false;
  }

  async signOut(): Promise<void> {
    const { error } = await this.client.auth.signOut({ scope: "global" });
    if (error) {
      await this.client.auth.signOut({ scope: "local" });
      this.sessionState.set(null);
      throw error;
    }
    this.sessionState.set(null);
  }

  private async restoreSession(): Promise<void> {
    const { data, error } = await this.client.auth.getSession();
    if (!error) this.sessionState.set(data.session);
  }

  private assertConfigured(): void {
    if (!this.isConfigured()) {
      throw new Error("ยังไม่ได้ตั้งค่า Supabase ใน apps/client/.env");
    }
  }
}
