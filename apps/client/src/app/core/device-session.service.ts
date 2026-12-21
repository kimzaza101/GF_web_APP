import { Injectable, signal } from "@angular/core";
import {
  ApiRoutes,
  DevicePairingCodeSchema,
  DeviceSessionSchema,
  DeviceSessionListSchema,
  DeviceSessionRevokeResponseSchema,
  type DeviceSession,
  type DeviceSessionSummary,
} from "@secretary/contracts";

import { RUNTIME_CONFIG } from "./runtime-config";
import { AuthService } from "./auth.service";
import { inject } from "@angular/core";
import {
  getSecureItem,
  initializeNativeSecureStorage,
  isNativePlatform,
  removeSecureItem,
  setSecureItem,
} from "./native-secure-storage";
import { RelayNetworkService } from "./relay-network.service";
import { DeviceReadCacheService } from "./device-read-cache.service";
import {
  clearTabDeviceSession,
  restoreTabDeviceSession,
  storeTabDeviceSession,
  TAB_DEVICE_SESSION_KEY,
} from "./tab-device-session-store.mjs";

const SESSION_KEY = TAB_DEVICE_SESSION_KEY;
const DEVICE_ID_KEY = "rev4-device-id";
const ACCESS_REFRESH_MARGIN_MS = 60_000;

@Injectable({ providedIn: "root" })
export class DeviceSessionService {
  private readonly config = inject(RUNTIME_CONFIG);
  private readonly auth = inject(AuthService);
  private readonly relay = inject(RelayNetworkService);
  private readonly readCache = inject(DeviceReadCacheService);
  private readonly native = isNativePlatform;
  private initialization: Promise<void> | null = null;
  private deviceIdValue: string | null = null;
  private sessionValue: DeviceSession | null = null;
  private refreshInFlight: Promise<DeviceSession | null> | null = null;

  readonly ready = signal(false);
  readonly paired = signal(false);
  readonly activeSessions = signal<DeviceSessionSummary[]>([]);
  readonly usesNativeSecureStorage = this.native;

  initialize(): Promise<void> {
    this.initialization ??= this.restore();
    return this.initialization;
  }

  /** Open the local shell/read replica without waiting for network refresh.
   * Every System request still requires a valid server-issued access token. */
  async canOpenCachedPages(): Promise<boolean> {
    try {
      await this.initialize();
    } catch {
      return false;
    }
    if (!this.sessionValue) return false;
    if (Date.parse(this.sessionValue.refreshExpiresAt) <= Date.now()) {
      await this.clearLocal();
      return false;
    }
    return true;
  }

  async pair(code: string): Promise<void> {
    await this.initialize();
    if (this.sessionValue) throw new Error("อุปกรณ์นี้จับคู่ไว้แล้ว");
    const normalizedCode = code.trim();
    if (!/^\d{6}$/u.test(normalizedCode)) {
      throw new Error("กรอกรหัสจับคู่ 6 หลัก");
    }
    const deviceId = await this.getOrCreateDeviceId();
    const supabaseAccessToken = await this.auth.getAccessToken();
    if (!supabaseAccessToken) {
      throw new Error("กรุณาเข้าสู่ระบบอีกครั้งก่อนจับคู่อุปกรณ์");
    }
    const response = await this.systemRequest(
      deviceId,
      supabaseAccessToken,
      `${ApiRoutes.deviceSessions}/pair`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${supabaseAccessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ code: normalizedCode, deviceId }),
      },
    );
    const value = await response.json().catch(() => null);
    if (!response.ok) throw apiError(value, "จับคู่อุปกรณ์ไม่สำเร็จ");
    const session = DeviceSessionSchema.parse(value);
    this.assertOwnDevice(session, deviceId);
    await this.storeSession(session);
  }

  async pairCurrentOwner(): Promise<void> {
    await this.initialize();
    if (this.sessionValue) throw new Error("อุปกรณ์นี้จับคู่ไว้แล้ว");
    const deviceId = await this.getOrCreateDeviceId();
    const accessToken = await this.auth.getAccessToken();
    if (!accessToken) {
      throw new Error("กรุณาเข้าสู่ระบบบัญชีเจ้าของก่อนจับคู่อุปกรณ์");
    }
    const response = await this.systemRequest(
      deviceId,
      accessToken,
      `${ApiRoutes.deviceSessions}/pairing-code`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: "{}",
      },
    );
    const value: unknown = await response.json().catch(() => null);
    if (!response.ok)
      throw apiError(value, "ขอรหัสจับคู่จากเครื่องหลักไม่สำเร็จ");
    const pairing = DevicePairingCodeSchema.parse(value);
    if (Date.parse(pairing.expiresAt) <= Date.now()) {
      throw new Error("รหัสจับคู่หมดอายุแล้ว โปรดลองอีกครั้ง");
    }
    await this.pair(pairing.code);
  }

  async getAccessToken(): Promise<string | null> {
    await this.initialize();
    const session = this.sessionValue;
    if (!session) return null;
    if (Date.parse(session.refreshExpiresAt) <= Date.now()) {
      await this.clearLocal();
      throw new Error("เซสชันอุปกรณ์หมดอายุ โปรดจับคู่ใหม่");
    }
    if (
      Date.parse(session.accessExpiresAt) >
      Date.now() + ACCESS_REFRESH_MARGIN_MS
    ) {
      return session.accessToken;
    }
    const refreshed = await this.refresh();
    if (!refreshed) throw new Error("เซสชันอุปกรณ์ใช้ไม่ได้ โปรดจับคู่ใหม่");
    return refreshed.accessToken;
  }

  async recoverRejectedAccessToken(
    rejectedAccessToken: string,
  ): Promise<string | null> {
    await this.initialize();
    const session = this.sessionValue;
    if (!session) return null;
    if (Date.parse(session.refreshExpiresAt) <= Date.now()) {
      await this.clearLocal();
      return null;
    }
    if (
      session.accessToken !== rejectedAccessToken &&
      Date.parse(session.accessExpiresAt) >
        Date.now() + ACCESS_REFRESH_MARGIN_MS
    ) {
      return session.accessToken;
    }
    const refreshed = await this.refresh();
    return refreshed?.accessToken ?? null;
  }

  async unpair(): Promise<void> {
    await this.initialize();
    let revokeFailure: Error | null = null;
    const session = this.sessionValue;
    if (session) {
      try {
        const accessToken = await this.getAccessToken();
        if (accessToken) {
          const response = await this.systemRequest(
            session.deviceId,
            accessToken,
            `${ApiRoutes.deviceSessions}/revoke`,
            {
              method: "POST",
              headers: { Authorization: `Bearer ${accessToken}` },
            },
          );
          if (!response.ok && response.status !== 401) {
            const body: unknown = await response.json().catch(() => null);
            revokeFailure = apiError(
              body,
              "เพิกถอนเซสชันบนเครื่องหลักไม่สำเร็จ",
            );
          }
        }
      } catch (cause) {
        revokeFailure =
          cause instanceof Error ? cause : new Error(String(cause));
      }
      if (this.config.remoteRelayEnabled) {
        try {
          await this.relay.revokeClientKey(session.deviceId);
        } catch (cause) {
          revokeFailure ??=
            cause instanceof Error ? cause : new Error(String(cause));
        }
      }
    }
    await this.clearLocal();
    if (revokeFailure) {
      throw new Error(
        `${revokeFailure.message} ล้างข้อมูลบนอุปกรณ์แล้ว แต่เซสชันฝั่งเครื่องหลักอาจยังอยู่จนกว่าจะหมดอายุ`,
      );
    }
  }

  async loadActiveSessions(): Promise<void> {
    const accessToken = await this.getAccessToken();
    if (!accessToken) {
      this.activeSessions.set([]);
      return;
    }
    const response = await this.systemRequest(
      currentDeviceId(await this.getOrCreateDeviceId(), this.sessionValue),
      accessToken,
      ApiRoutes.deviceSessions,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    const value: unknown = await response.json().catch(() => null);
    if (!response.ok) throw apiError(value, "โหลดรายการอุปกรณ์ไม่สำเร็จ");
    this.activeSessions.set(DeviceSessionListSchema.parse(value));
  }

  async revokeOtherSession(sessionId: string): Promise<void> {
    const current = this.sessionValue;
    if (!current) throw new Error("อุปกรณ์นี้ยังไม่ได้จับคู่");
    if (sessionId === current.sessionId) {
      throw new Error("ใช้ยกเลิกการจับคู่สำหรับอุปกรณ์นี้");
    }
    const accessToken = await this.getAccessToken();
    if (!accessToken) throw new Error("เซสชันอุปกรณ์ใช้ไม่ได้ โปรดจับคู่ใหม่");
    const response = await this.systemRequest(
      current.deviceId,
      accessToken,
      `${ApiRoutes.deviceSessions}/${sessionId}/revoke`,
      { method: "POST", headers: { Authorization: `Bearer ${accessToken}` } },
    );
    const value: unknown = await response.json().catch(() => null);
    if (!response.ok) throw apiError(value, "เพิกถอนอุปกรณ์ไม่สำเร็จ");
    DeviceSessionRevokeResponseSchema.parse(value);
    await this.loadActiveSessions();
  }

  async clearLocal(): Promise<void> {
    await this.initialize();
    this.sessionValue = null;
    this.paired.set(false);
    this.activeSessions.set([]);
    await this.readCache.setSession(null);
    if (this.native) await removeSecureItem(SESSION_KEY);
    else clearTabDeviceSession(sessionStorage);
  }

  private async restore(): Promise<void> {
    try {
      if (this.native) {
        await initializeNativeSecureStorage();
        const stored = await getSecureItem(SESSION_KEY);
        if (stored) {
          const parsed = DeviceSessionSchema.safeParse(
            JSON.parse(stored) as unknown,
          );
          if (
            parsed.success &&
            Date.parse(parsed.data.refreshExpiresAt) > Date.now()
          ) {
            this.sessionValue = parsed.data;
            this.paired.set(true);
          } else {
            await removeSecureItem(SESSION_KEY);
          }
        }
      } else {
        this.sessionValue = restoreTabDeviceSession(sessionStorage, (value) =>
          DeviceSessionSchema.safeParse(value),
        );
        if (this.sessionValue) this.paired.set(true);
      }
      const storedDeviceId = this.native
        ? await getSecureItem(DEVICE_ID_KEY)
        : sessionStorage.getItem(DEVICE_ID_KEY);
      this.deviceIdValue = isUuid(storedDeviceId) ? storedDeviceId : null;
      if (this.sessionValue && !this.deviceIdValue) {
        this.deviceIdValue = this.sessionValue.deviceId;
        if (this.native) {
          await setSecureItem(DEVICE_ID_KEY, this.deviceIdValue);
        } else {
          sessionStorage.setItem(DEVICE_ID_KEY, this.deviceIdValue);
        }
      } else if (
        this.sessionValue &&
        this.sessionValue.deviceId !== this.deviceIdValue
      ) {
        this.sessionValue = null;
        this.paired.set(false);
        if (this.native) await removeSecureItem(SESSION_KEY);
        else clearTabDeviceSession(sessionStorage);
      }
    } catch (cause) {
      this.initialization = null;
      throw new Error(
        `เปิด secure storage ไม่สำเร็จ: ${cause instanceof Error ? cause.message : String(cause)}`,
      );
    } finally {
      await this.readCache.setSession(this.sessionValue);
      this.ready.set(true);
    }
  }

  async getOrCreateDeviceId(): Promise<string> {
    if (this.deviceIdValue) return this.deviceIdValue;
    if (this.native) await initializeNativeSecureStorage();
    const stored = this.native
      ? await getSecureItem(DEVICE_ID_KEY)
      : sessionStorage.getItem(DEVICE_ID_KEY);
    if (isUuid(stored)) {
      this.deviceIdValue = stored;
      return stored;
    }
    const deviceId = crypto.randomUUID();
    this.deviceIdValue = deviceId;
    if (this.native) await setSecureItem(DEVICE_ID_KEY, deviceId);
    else sessionStorage.setItem(DEVICE_ID_KEY, deviceId);
    return deviceId;
  }

  private async refresh(): Promise<DeviceSession | null> {
    this.refreshInFlight ??= this.rotateRefreshToken();
    try {
      return await this.refreshInFlight;
    } finally {
      this.refreshInFlight = null;
    }
  }

  private async rotateRefreshToken(): Promise<DeviceSession | null> {
    const current = this.sessionValue;
    if (!current) return null;
    const response = await this.systemRequest(
      current.deviceId,
      null,
      `${ApiRoutes.deviceSessions}/refresh`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken: current.refreshToken }),
      },
    );
    const value = await response.json().catch(() => null);
    if (response.status === 401) {
      await this.clearLocal();
      return null;
    }
    if (!response.ok) throw apiError(value, "ต่ออายุเซสชันอุปกรณ์ไม่สำเร็จ");
    const session = DeviceSessionSchema.parse(value);
    this.assertOwnDevice(session, current.deviceId);
    await this.storeSession(session);
    return session;
  }

  private async storeSession(session: DeviceSession): Promise<void> {
    try {
      if (this.native) {
        await setSecureItem(SESSION_KEY, JSON.stringify(session));
      } else {
        storeTabDeviceSession(sessionStorage, session);
      }
    } catch (cause) {
      this.sessionValue = null;
      this.paired.set(false);
      try {
        if (this.native) await removeSecureItem(SESSION_KEY);
        else clearTabDeviceSession(sessionStorage);
      } catch {
        // Best effort cleanup; the issued server session is still revoked below.
      }
      await this.revokeIssuedSession(session.accessToken).catch(
        () => undefined,
      );
      throw new Error(
        `บันทึก session ของอุปกรณ์ไม่สำเร็จ: ${cause instanceof Error ? cause.message : String(cause)}`,
      );
    }
    this.sessionValue = session;
    await this.readCache.setSession(session);
    this.paired.set(true);
  }

  private async revokeIssuedSession(accessToken: string): Promise<void> {
    const session = this.sessionValue;
    const deviceId = session?.deviceId ?? (await this.getOrCreateDeviceId());
    await this.systemRequest(
      deviceId,
      accessToken,
      `${ApiRoutes.deviceSessions}/revoke`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );
  }

  private assertOwnDevice(session: DeviceSession, deviceId: string): void {
    if (session.deviceId !== deviceId) {
      throw new Error("เซิร์ฟเวอร์ส่งเซสชันของอุปกรณ์อื่นกลับมา");
    }
  }

  private endpoint(path: string): URL {
    return new URL(path.replace(/^\//u, ""), `${this.config.apiBaseUrl}/`);
  }

  private systemRequest(
    deviceId: string,
    accessToken: string | null,
    path: string,
    init: RequestInit,
  ): Promise<Response> {
    if (this.config.remoteRelayEnabled) {
      return this.relay.requestSystem(deviceId, accessToken, path, init);
    }
    return fetch(this.endpoint(path), init);
  }
}

function isUuid(value: string | null): value is string {
  return (
    value !== null &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(
      value,
    )
  );
}

function currentDeviceId(
  deviceId: string,
  session: DeviceSession | null,
): string {
  return session?.deviceId ?? deviceId;
}

function apiError(value: unknown, fallback: string): Error {
  if (
    value &&
    typeof value === "object" &&
    "error" in value &&
    value.error &&
    typeof value.error === "object" &&
    "message" in value.error &&
    typeof value.error.message === "string"
  )
    return new Error(value.error.message);
  return new Error(fallback);
}
