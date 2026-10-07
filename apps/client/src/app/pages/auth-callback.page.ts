import { Component, inject } from "@angular/core";
import { ActivatedRoute, Router, RouterLink } from "@angular/router";
import { IonContent, IonNote, IonSpinner } from "@ionic/angular";

import { AuthService } from "../core/auth.service";

@Component({
  selector: "app-auth-callback-page",
  standalone: true,
  imports: [IonContent, IonNote, IonSpinner, RouterLink],
  template: `
    <ion-content>
      <main class="auth-page auth-callback">
        @if (!error) {
          <ion-spinner aria-label="กำลังตรวจสอบลิงก์"></ion-spinner>
          <p>กำลังตรวจสอบลิงก์…</p>
        } @else {
          <ion-note color="danger" role="alert">{{ error }}</ion-note>
          <a routerLink="/login">กลับไปเข้าสู่ระบบ</a>
        }
      </main>
    </ion-content>
  `,
})
export class AuthCallbackPageComponent {
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  error = "";

  constructor() {
    void this.complete();
  }

  private async complete(): Promise<void> {
    const params = this.route.snapshot.queryParamMap;
    const fragment = this.route.snapshot.fragment;
    const hashParams = new URLSearchParams(fragment?.replace(/^#/u, "") ?? "");
    const providerError =
      params.get("error_description") ?? hashParams.get("error_description");
    if (providerError) {
      this.error = "ลิงก์ยืนยันหมดอายุหรือไม่ถูกต้อง กรุณาขอลิงก์ใหม่";
      return;
    }

    const code = params.get("code");
    const type = params.get("type") ?? hashParams.get("type");
    try {
      const completed = await this.auth.finishAuthCallback(code, fragment);
      if (!completed) {
        this.error = "ไม่พบข้อมูลยืนยันตัวตนในลิงก์นี้ กรุณาขอลิงก์ใหม่";
        return;
      }
      const destination = type === "recovery" ? "/reset-password" : "/home";
      await this.router.navigateByUrl(destination, { replaceUrl: true });
    } catch {
      this.error = "ลิงก์ยืนยันหมดอายุหรือไม่ถูกต้อง กรุณาขอลิงก์ใหม่";
    }
  }
}
