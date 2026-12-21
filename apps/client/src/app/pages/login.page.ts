import { ChangeDetectorRef, Component, inject } from "@angular/core";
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
import { DeviceSessionService } from "../core/device-session.service";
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
                  [disabled]="busy || pairingBusy"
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
                  [disabled]="busy || pairingBusy"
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
              @if (auth.user() && !deviceSessions.paired()) {
                <ion-note
                  color="warning"
                  class="auth-message"
                  aria-live="polite"
                >
                  เข้าสู่ระบบบัญชีแล้ว แต่ยังจับคู่กับเครื่องหลักไม่สำเร็จ
                  @if (pairingError) {
                    รายละเอียด: {{ pairingError }}
                  } @else {
                    เลื่อนลงไปตรวจสถานะการจับคู่
                  }
                </ion-note>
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
                [disabled]="busy || pairingBusy || !auth.isConfigured()"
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
        <ion-card class="auth-card">
          <ion-card-header
            ><ion-card-title
              >จับคู่กับเครื่องหลัก</ion-card-title
            ></ion-card-header
          >
          <ion-card-content>
            <p class="auth-help">
              หลังเข้าสู่ระบบ บัญชีเจ้าของสามารถยืนยันการจับคู่กับเครื่องหลัก
              ผ่าน relay ได้โดยตรง หรือใช้รหัสครั้งเดียวที่สร้างบนเครื่องหลัก
            </p>
            <p class="auth-help">
              @if (deviceSessions.usesNativeSecureStorage) {
                session จะเก็บใน secure storage ของอุปกรณ์
              } @else {
                เว็บเก็บ session ใน sessionStorage ของแท็บนี้ เพื่อรองรับ
                reload; เมื่อปิดแท็บจะจับคู่ใหม่
              }
            </p>
            @if (auth.user()) {
              <ion-button
                expand="block"
                fill="outline"
                [disabled]="busy || pairingBusy || !deviceSessions.ready()"
                (click)="pairCurrentOwner()"
                >จับคู่ด้วยบัญชีเจ้าของที่เข้าสู่ระบบ</ion-button
              >
            }
            <form (ngSubmit)="pairDevice()">
              <ion-item>
                <ion-label position="stacked">รหัสจับคู่ 6 หลัก</ion-label>
                <ion-input
                  [(ngModel)]="pairingCode"
                  name="devicePairingCode"
                  type="password"
                  inputmode="numeric"
                  autocomplete="one-time-code"
                  maxlength="6"
                  [disabled]="busy || pairingBusy"
                  required
                />
              </ion-item>
              @if (pairingError) {
                <ion-note
                  color="danger"
                  class="auth-message"
                  aria-live="polite"
                >
                  {{ pairingError }}
                </ion-note>
              }
              <ion-button
                expand="block"
                type="submit"
                [disabled]="busy || pairingBusy || !deviceSessions.ready()"
              >
                {{ pairingBusy ? "กำลังจับคู่…" : "จับคู่และเข้าสู่ระบบ" }}
              </ion-button>
            </form>
          </ion-card-content>
        </ion-card>
      </main>
    </ion-content>
  `,
})
export class LoginPageComponent {
  readonly auth = inject(AuthService);
  readonly deviceSessions = inject(DeviceSessionService);
  readonly config = inject(RUNTIME_CONFIG);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  email = "";
  password = "";
  busy = false;
  error = "";
  pairingCode = "";
  pairingBusy = false;
  pairingError = "";
  readonly signupDisabled =
    this.route.snapshot.queryParamMap.get("signupDisabled") === "true";

  constructor() {
    void this.deviceSessions.initialize().catch((cause: unknown) => {
      this.pairingError =
        cause instanceof Error
          ? cause.message
          : "เปิด secure storage ไม่สำเร็จ";
      this.changeDetector.markForCheck();
    });
  }

  async submit(): Promise<void> {
    if (this.busy || this.pairingBusy) return;
    this.error = "";
    this.pairingError = "";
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
      await this.deviceSessions.initialize();
      if (!this.deviceSessions.paired()) {
        this.pairingBusy = true;
        this.changeDetector.markForCheck();
        try {
          await this.deviceSessions.pairCurrentOwner();
        } catch (cause) {
          this.pairingError =
            cause instanceof Error ? cause.message : "จับคู่อุปกรณ์ไม่สำเร็จ";
          return;
        } finally {
          this.pairingBusy = false;
          this.changeDetector.markForCheck();
        }
      }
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
      this.changeDetector.markForCheck();
    }
  }

  async pairDevice(): Promise<void> {
    if (this.busy || this.pairingBusy) return;
    this.pairingError = "";
    if (!/^\d{6}$/.test(this.pairingCode.trim())) {
      this.pairingError = "กรุณากรอกรหัสจับคู่ 6 หลัก";
      return;
    }
    this.pairingBusy = true;
    try {
      await this.deviceSessions.pair(this.pairingCode.trim());
      const requestedPath = this.route.snapshot.queryParamMap.get("returnUrl");
      const returnUrl =
        requestedPath?.startsWith("/") && !requestedPath.startsWith("//")
          ? requestedPath
          : "/home";
      await this.router.navigateByUrl(returnUrl, { replaceUrl: true });
    } catch (cause) {
      this.pairingError =
        cause instanceof Error ? cause.message : "จับคู่อุปกรณ์ไม่สำเร็จ";
    } finally {
      this.pairingBusy = false;
      this.changeDetector.markForCheck();
    }
  }

  async pairCurrentOwner(): Promise<void> {
    if (this.busy || this.pairingBusy) return;
    this.pairingError = "";
    this.pairingBusy = true;
    try {
      await this.deviceSessions.pairCurrentOwner();
      const requestedPath = this.route.snapshot.queryParamMap.get("returnUrl");
      const returnUrl =
        requestedPath?.startsWith("/") && !requestedPath.startsWith("//")
          ? requestedPath
          : "/home";
      await this.router.navigateByUrl(returnUrl, { replaceUrl: true });
    } catch (cause) {
      this.pairingError =
        cause instanceof Error ? cause.message : "จับคู่อุปกรณ์ไม่สำเร็จ";
    } finally {
      this.pairingBusy = false;
      this.changeDetector.markForCheck();
    }
  }
}
