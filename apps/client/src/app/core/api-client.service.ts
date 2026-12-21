import { Injectable, inject } from "@angular/core";

import { AuthService } from "./auth.service";
import { resolveBusinessDataRoute } from "./business-data-routing";
import { DeviceSessionService } from "./device-session.service";
import {
  DEVICE_PAIRING_REQUIRED_MESSAGE,
  localApiErrorMessage,
  recoverRejectedDeviceSession,
} from "./local-api-error.mjs";
import { RelayNetworkService } from "./relay-network.service";
import { RUNTIME_CONFIG } from "./runtime-config";

@Injectable({ providedIn: "root" })
export class ApiClientService {
  private readonly auth = inject(AuthService);
  private readonly deviceSessions = inject(DeviceSessionService);
  private readonly relay = inject(RelayNetworkService);
  private readonly config = inject(RUNTIME_CONFIG);

  get usesLocalBusinessData(): boolean {
    return this.config.systemDataBackend === "local";
  }

  async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const token = await this.auth.getAccessToken();
    if (!token) throw new Error("กรุณาเข้าสู่ระบบอีกครั้ง");

    return this.requestWithToken<T>(path, token, init);
  }

  async requestLocal<T>(path: string, init: RequestInit = {}): Promise<T> {
    const response = await this.requestLocalResponse(path, init);
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) throw responseError(body, "เชื่อมต่อ API ไม่สำเร็จ");
    return body as T;
  }

  async requestLocalBlob(path: string, init: RequestInit = {}): Promise<Blob> {
    if (this.config.remoteRelayEnabled) {
      throw new Error("ดาวน์โหลดไฟล์ผ่าน relay ยังไม่เปิดใช้งาน");
    }
    const response = await this.requestLocalResponse(path, init);
    if (!response.ok) {
      const body: unknown = await response.json().catch(() => null);
      throw responseError(body, "ดาวน์โหลดไฟล์จาก API ไม่สำเร็จ");
    }
    return response.blob();
  }

  async requestLocalResponse(
    path: string,
    init: RequestInit = {},
  ): Promise<Response> {
    const deviceToken = await this.deviceSessions.getAccessToken();
    if (!deviceToken) throw new Error(DEVICE_PAIRING_REQUIRED_MESSAGE);
    const response = await this.sendLocalRequest(path, deviceToken, init);
    return recoverRejectedDeviceSession(response, deviceToken, {
      refreshAccessToken: (rejectedToken) =>
        this.deviceSessions.recoverRejectedAccessToken(rejectedToken),
      // The API guard returns this exact error before a controller can mutate data.
      retryRequest: (refreshedToken) =>
        this.sendLocalRequest(path, refreshedToken, init),
      clearSession: () => this.deviceSessions.clearLocal(),
    });
  }

  async requestBusinessData<T>(
    supabasePath: string,
    localPath: string,
    init: RequestInit = {},
  ): Promise<T> {
    const route = resolveBusinessDataRoute(
      this.config.systemDataBackend,
      supabasePath,
      localPath,
    );
    if (route.backend === "local") {
      return this.requestLocal<T>(route.path, init);
    }
    return this.request<T>(route.path, init);
  }

  async getLocalApiAccessToken(): Promise<string | null> {
    return this.deviceSessions.getAccessToken();
  }

  private async sendLocalRequest(
    path: string,
    deviceToken: string,
    init: RequestInit,
  ): Promise<Response> {
    if (this.config.remoteRelayEnabled) {
      const deviceId = await this.deviceSessions.getOrCreateDeviceId();
      const relayPath = path.startsWith("/") ? path : "/" + path;
      return this.relay.requestSystem(deviceId, deviceToken, relayPath, init);
    }
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${deviceToken}`);
    const isFormData =
      typeof FormData !== "undefined" && init.body instanceof FormData;
    if (
      init.body !== undefined &&
      !isFormData &&
      !headers.has("Content-Type")
    ) {
      headers.set("Content-Type", "application/json");
    }
    return this.fetchApi(
      new URL(path.replace(/^\//u, ""), `${this.config.apiBaseUrl}/`),
      { ...init, headers },
    );
  }

  private async requestWithToken<T>(
    path: string,
    token: string,
    init: RequestInit,
  ): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${token}`);
    const isFormData =
      typeof FormData !== "undefined" && init.body instanceof FormData;
    if (
      init.body !== undefined &&
      !isFormData &&
      !headers.has("Content-Type")
    ) {
      headers.set("Content-Type", "application/json");
    }

    const response = await this.fetchApi(
      new URL(path.replace(/^\//u, ""), `${this.config.apiBaseUrl}/`),
      {
        ...init,
        headers,
      },
    );
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const message =
        body &&
        typeof body === "object" &&
        "error" in body &&
        body.error &&
        typeof body.error === "object" &&
        "message" in body.error &&
        typeof body.error.message === "string"
          ? body.error.message
          : "เชื่อมต่อ API ไม่สำเร็จ";
      throw new Error(message);
    }
    return body as T;
  }

  private async fetchApi(
    input: RequestInfo | URL,
    init: RequestInit,
  ): Promise<Response> {
    try {
      return await fetch(input, init);
    } catch (error) {
      if (error instanceof TypeError) {
        throw new Error(
          "ติดต่อ API ของระบบไม่ได้ — ตรวจเครือข่ายส่วนตัวหรือสถานะ PC",
        );
      }
      throw error;
    }
  }
}

function responseError(value: unknown, fallback: string): Error {
  return new Error(localApiErrorMessage(value, fallback));
}
