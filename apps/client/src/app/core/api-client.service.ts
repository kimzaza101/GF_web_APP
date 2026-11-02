import { Injectable, inject } from "@angular/core";

import { AuthService } from "./auth.service";
import { resolveBusinessDataRoute } from "./business-data-routing";
import { localApiErrorMessage } from "./local-api-error.mjs";
import { RUNTIME_CONFIG } from "./runtime-config";
import { SystemConnectivityService } from "./system-connectivity.service";

@Injectable({ providedIn: "root" })
export class ApiClientService {
  private readonly auth = inject(AuthService);
  private readonly connectivity = inject(SystemConnectivityService);
  private readonly config = inject(RUNTIME_CONFIG);

  get usesLocalBusinessData(): boolean {
    return this.config.systemDataBackend === "local";
  }

  async requestLocal<T>(path: string, init: RequestInit = {}): Promise<T> {
    const response = await this.requestLocalResponse(path, init);
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) throw responseError(body, "เชื่อมต่อ API ไม่สำเร็จ");
    return body as T;
  }

  async requestLocalBlob(path: string, init: RequestInit = {}): Promise<Blob> {
    const response = await this.requestLocalResponse(path, init);
    if (!response.ok) {
      const body: unknown = await response.json().catch(() => null);
      throw responseError(body, "ดาวน์โหลดไฟล์จาก API ไม่สำเร็จ");
    }
    return response.blob();
  }

  /** Calls the System API directly with the Supabase session JWT. */
  async requestLocalResponse(
    path: string,
    init: RequestInit = {},
  ): Promise<Response> {
    const token = await this.auth.getAccessToken();
    if (!token) throw new Error("กรุณาเข้าสู่ระบบอีกครั้ง");
    await this.connectivity.ensureAwake();
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${token}`);
    // String bodies are always JSON here; FormData and binary bodies set their own type.
    if (typeof init.body === "string" && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    try {
      const response = await fetch(
        new URL(path.replace(/^\//u, ""), `${this.config.apiBaseUrl}/`),
        { ...init, headers },
      );
      this.connectivity.markResponded();
      return response;
    } catch (error) {
      if (error instanceof TypeError) {
        this.connectivity.markUnreachable();
        throw new Error(
          "ติดต่อ API ของระบบไม่ได้ — ตรวจอินเทอร์เน็ตแล้วลองใหม่",
        );
      }
      throw error;
    }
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
    return this.requestLocal<T>(route.path, init);
  }
}

function responseError(value: unknown, fallback: string): Error {
  return new Error(localApiErrorMessage(value, fallback));
}
