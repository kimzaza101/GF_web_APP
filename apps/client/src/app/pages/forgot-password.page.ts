import { Component, inject } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { RouterLink } from "@angular/router";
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
  selector: "app-forgot-password-page",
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
      <ion-toolbar><ion-title>รีเซ็ตรหัสผ่าน</ion-title></ion-toolbar>
    </ion-header>
    <ion-content>
      <main class="auth-page">
        <ion-card class="auth-card">
          <ion-card-header
            ><ion-card-title
              >ขอลิงก์ตั้งรหัสผ่านใหม่</ion-card-title
            ></ion-card-header
          >
          <ion-card-content>
            <p class="auth-help">
              กรอกอีเมล แล้วตรวจกล่องจดหมายเพื่อเปิดลิงก์ตั้งรหัสผ่าน
            </p>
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
                {{ busy ? "กำลังส่ง…" : "ส่งลิงก์" }}
              </ion-button>
            </form>
            <nav class="auth-nav">
              <a routerLink="/login">กลับไปเข้าสู่ระบบ</a>
            </nav>
          </ion-card-content>
        </ion-card>
      </main>
    </ion-content>
  `,
})
export class ForgotPasswordPageComponent {
  readonly auth = inject(AuthService);
  email = "";
  busy = false;
  error = "";
  notice = "";

  async submit(): Promise<void> {
    this.error = "";
    this.notice = "";
    this.busy = true;
    try {
      await this.auth.sendPasswordReset(this.email.trim());
      this.notice = "หากอีเมลนี้มีบัญชีอยู่ ระบบจะส่งลิงก์ตั้งรหัสผ่านให้";
    } catch (cause) {
      this.error = cause instanceof Error ? cause.message : "ส่งลิงก์ไม่สำเร็จ";
    } finally {
      this.busy = false;
    }
  }
}
