import { Component, inject } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Router, RouterLink } from "@angular/router";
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

@Component({
  selector: "app-register-page",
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
      <ion-toolbar><ion-title>สมัครสมาชิก</ion-title></ion-toolbar>
    </ion-header>
    <ion-content>
      <main class="auth-page">
        <ion-card class="auth-card">
          <ion-card-header
            ><ion-card-title>สร้างบัญชี</ion-card-title></ion-card-header
          >
          <ion-card-content>
            <p class="auth-help">ระบบจะส่งลิงก์ยืนยันไปยังอีเมลของคุณ</p>
            <form (ngSubmit)="submit()">
              <ion-item>
                <ion-label position="stacked"
                  >ชื่อที่แสดง (ไม่บังคับ)</ion-label
                >
                <ion-input
                  [(ngModel)]="displayName"
                  name="displayName"
                  maxlength="80"
                  autocomplete="name"
                />
              </ion-item>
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
                <ion-label position="stacked"
                  >รหัสผ่าน (อย่างน้อย 12 ตัวอักษร)</ion-label
                >
                <ion-input
                  [(ngModel)]="password"
                  name="password"
                  type="password"
                  autocomplete="new-password"
                  minlength="12"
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
              @if (notice) {
                <ion-note
                  color="success"
                  class="auth-message"
                  aria-live="polite"
                  >{{ notice }}</ion-note
                >
              }
              @if (error) {
                <ion-note
                  color="danger"
                  class="auth-message"
                  aria-live="polite"
                  >{{ error }}</ion-note
                >
              }
              <ion-button
                expand="block"
                type="submit"
                [disabled]="busy || !auth.isConfigured()"
              >
                {{ busy ? "กำลังสร้างบัญชี…" : "สร้างบัญชี" }}
              </ion-button>
            </form>
            <nav class="auth-nav" aria-label="ลิงก์บัญชี">
              <a routerLink="/login">มีบัญชีแล้ว? เข้าสู่ระบบ</a>
            </nav>
          </ion-card-content>
        </ion-card>
      </main>
    </ion-content>
  `,
})
export class RegisterPageComponent {
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  displayName = "";
  email = "";
  password = "";
  busy = false;
  error = "";
  notice = "";

  async submit(): Promise<void> {
    this.error = "";
    this.notice = "";
    this.busy = true;
    try {
      const hasSession = await this.auth.signUp(
        this.email.trim(),
        this.password,
        this.displayName,
      );
      if (hasSession) {
        await this.router.navigateByUrl("/home", { replaceUrl: true });
      } else {
        this.notice = "ส่งอีเมลยืนยันแล้ว เปิดลิงก์ในอีเมลเพื่อเปิดใช้งานบัญชี";
      }
    } catch (cause) {
      this.error =
        cause instanceof Error ? cause.message : "สร้างบัญชีไม่สำเร็จ";
    } finally {
      this.busy = false;
    }
  }
}
