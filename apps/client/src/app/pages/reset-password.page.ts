import { Component, inject } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Router } from "@angular/router";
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
  selector: "app-reset-password-page",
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
  ],
  template: `
    <ion-header>
      <ion-toolbar><ion-title>ตั้งรหัสผ่านใหม่</ion-title></ion-toolbar>
    </ion-header>
    <ion-content>
      <main class="auth-page">
        <ion-card class="auth-card">
          <ion-card-header
            ><ion-card-title>ตั้งรหัสผ่านใหม่</ion-card-title></ion-card-header
          >
          <ion-card-content>
            <form (ngSubmit)="submit()">
              <ion-item>
                <ion-label position="stacked"
                  >รหัสผ่านใหม่ (อย่างน้อย 12 ตัวอักษร)</ion-label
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
              <ion-item>
                <ion-label position="stacked">ยืนยันรหัสผ่านใหม่</ion-label>
                <ion-input
                  [(ngModel)]="confirmation"
                  name="confirmation"
                  type="password"
                  autocomplete="new-password"
                  minlength="12"
                  required
                />
              </ion-item>
              @if (error) {
                <ion-note
                  color="danger"
                  class="auth-message"
                  aria-live="polite"
                  >{{ error }}</ion-note
                >
              }
              <ion-button expand="block" type="submit" [disabled]="busy">
                {{ busy ? "กำลังบันทึก…" : "บันทึกรหัสผ่าน" }}
              </ion-button>
            </form>
          </ion-card-content>
        </ion-card>
      </main>
    </ion-content>
  `,
})
export class ResetPasswordPageComponent {
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  password = "";
  confirmation = "";
  busy = false;
  error = "";

  async submit(): Promise<void> {
    this.error = "";
    if (this.password.length < 12) {
      this.error = "รหัสผ่านต้องมีอย่างน้อย 12 ตัวอักษร";
      return;
    }
    if (this.password !== this.confirmation) {
      this.error = "รหัสผ่านทั้งสองช่องไม่ตรงกัน";
      return;
    }
    this.busy = true;
    try {
      await this.auth.updatePassword(this.password);
      await this.router.navigateByUrl("/home", { replaceUrl: true });
    } catch (cause) {
      this.error =
        cause instanceof Error ? cause.message : "บันทึกรหัสผ่านไม่สำเร็จ";
    } finally {
      this.busy = false;
    }
  }
}
