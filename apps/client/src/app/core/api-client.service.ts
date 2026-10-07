import { Injectable, inject } from "@angular/core";

import { AuthService } from "./auth.service";
import { RUNTIME_CONFIG } from "./runtime-config";

@Injectable({ providedIn: "root" })
export class ApiClientService {
  private readonly auth = inject(AuthService);
  private readonly config = inject(RUNTIME_CONFIG);

  async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const token = await this.auth.getAccessToken();
    if (!token) throw new Error("กรุณาเข้าสู่ระบบอีกครั้ง");

    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${token}`);
    if (init.body !== undefined && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    const response = await fetch(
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
}
