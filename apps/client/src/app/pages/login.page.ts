import { Component, inject } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { ActivatedRoute, Router, RouterLink } from "@angular/router";
import {
  IonButton,
  IonCard,
  IonCardContent,
  IonCardHeader,
  IonCardTitle,
  IonContent,
  IonHeader,
  IonInput,
  IonItem,
  IonLabel,
  IonNote,
  IonTitle,
  IonToolbar,
} from "@ionic/angular";

import { AuthService } from "../core/auth.service";
import { RUNTIME_CONFIG } from "../core/runtime-config";

@Component({
  selector: "app-login-page",
  standalone: true,
  imports: [
    FormsModule,
    IonButton,
    IonCard,
    IonCardContent,
    IonCardHeader,
    IonCardTitle,
    IonContent,
    IonHeader,
    IonInput,
    IonItem,
    IonLabel,
    IonNote,
    IonTitle,
    IonToolbar,
    RouterLink,
  ],
  template: `
    <ion-header>
      <ion-toolbar><ion-title>เข้าสู่ระบบ</ion-title></ion-toolbar>
    </ion-header>
    <ion-content>
      <main class="auth-page">
        <ion-card class="auth-card">
          <ion-card-header
            ><ion-card-title>ยินดีต้อนรับกลับ</ion-card-title></ion-card-header
          >
          <ion-card-content>
            <p class="auth-help">เข้าสู่ระบบเพื่อใช้งานข้อมูลส่วนตัวของคุณ</p>
            <form (ngSubmit)="submit()">
              <ion-item>
                <ion-label position="stacked">อีเมล</ion-label>
                <ion-input
                  [(ngModel)]="email"
                  name="email"
                  type="email"
                  autocomplete="email"
                  inputmode="email"
                  required
                />
              </ion-item>
              <ion-item>
                <ion-label position="stacked">รหัสผ่าน</ion-label>
                <ion-input
                  [(ngModel)]="password"
                  name="password"
                  type="password"
                  autocomplete="current-password"
                  required
                />
              </ion-item>
              @if (!auth.isConfigured()) {
                <ion-note
                  color="warning"
                  class="auth-message"
                  aria-live="polite"
                >
                  ยังไม่ได้ตั้งค่า Supabase: เติมค่าใน apps/client/.env
                  แล้วเริ่มแอปใหม่
                </ion-note>
              }
              @if (error) {
                <ion-note
                  color="danger"
                  class="auth-message"
                  aria-live="polite"
                  >{{ error }}</ion-note
                >
              }
              @if (signupDisabled) {
                <ion-note
                  color="medium"
                  class="auth-message"
                  aria-live="polite"
                >
                  ปิดการสมัครบัญชีใหม่ไว้
                  เข้าสู่ระบบด้วยบัญชีเจ้าของที่ได้รับอนุญาต
                </ion-note>
              }
              <ion-button
                expand="block"
                type="submit"
                [disabled]="busy || !auth.isConfigured()"
              >
                {{ busy ? "กำลังเข้าสู่ระบบ…" : "เข้าสู่ระบบ" }}
              </ion-button>
            </form>
            <nav class="auth-nav" aria-label="ลิงก์บัญชี">
              <a routerLink="/forgot-password">ลืมรหัสผ่าน</a>
              @if (config.publicSignupEnabled) {
                <a routerLink="/register">สร้างบัญชีใหม่</a>
              }
            </nav>
          </ion-card-content>
        </ion-card>
      </main>
    </ion-content>
  `,
})
export class LoginPageComponent {
  readonly auth = inject(AuthService);
  readonly config = inject(RUNTIME_CONFIG);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  email = "";
  password = "";
  busy = false;
  error = "";
  readonly signupDisabled =
    this.route.snapshot.queryParamMap.get("signupDisabled") === "true";

  async submit(): Promise<void> {
    this.error = "";
    const email = this.email.trim();
    if (!email || !this.password) {
      this.error = "กรุณากรอกอีเมลและรหัสผ่าน";
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      this.error = "กรุณากรอกอีเมลให้ถูกต้อง";
      return;
    }
    this.busy = true;
    try {
      await this.auth.signIn(email, this.password);
      const requestedPath = this.route.snapshot.queryParamMap.get("returnUrl");
      const returnUrl =
        requestedPath?.startsWith("/") && !requestedPath.startsWith("//")
          ? requestedPath
          : "/home";
      await this.router.navigateByUrl(returnUrl, { replaceUrl: true });
    } catch (cause) {
      this.error =
        cause instanceof Error ? cause.message : "เข้าสู่ระบบไม่สำเร็จ";
    } finally {
      this.busy = false;
    }
  }
}
