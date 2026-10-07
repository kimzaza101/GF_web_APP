import { Component, inject, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { RouterLink } from "@angular/router";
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
import type { Profile } from "@secretary/contracts";

import { AuthService } from "../core/auth.service";
import { ProfileApiService } from "../core/profile-api.service";

@Component({
  selector: "app-profile-settings-page",
  standalone: true,
  imports: [
    FormsModule,
    RouterLink,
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
      <ion-toolbar><ion-title>ตั้งค่าบัญชี</ion-title></ion-toolbar>
    </ion-header>
    <ion-content>
      <main class="settings-page">
        <ion-card>
          <ion-card-header
            ><ion-card-title>โปรไฟล์</ion-card-title></ion-card-header
          >
          <ion-card-content>
            @if (email) {
              <p class="auth-help">{{ email }}</p>
            }
            <form (ngSubmit)="save()">
              <ion-item>
                <ion-label position="stacked">ชื่อที่แสดง</ion-label>
                <ion-input
                  [(ngModel)]="displayName"
                  name="displayName"
                  maxlength="80"
                />
              </ion-item>
              <ion-item>
                <ion-label position="stacked">เขตเวลา (IANA)</ion-label>
                <ion-input
                  [(ngModel)]="timezone"
                  name="timezone"
                  placeholder="Asia/Bangkok"
                  required
                />
              </ion-item>
              <ion-item>
                <ion-label position="stacked">ภาษา (BCP 47)</ion-label>
                <ion-input
                  [(ngModel)]="locale"
                  name="locale"
                  placeholder="th-TH"
                  required
                />
              </ion-item>
              @if (error()) {
                <ion-note
                  color="danger"
                  class="auth-message"
                  aria-live="polite"
                  >{{ error() }}</ion-note
                >
              }
              @if (saved()) {
                <ion-note
                  color="success"
                  class="auth-message"
                  aria-live="polite"
                  >บันทึกแล้ว</ion-note
                >
              }
              <ion-button expand="block" type="submit" [disabled]="busy()">
                {{ busy() ? "กำลังบันทึก…" : "บันทึกโปรไฟล์" }}
              </ion-button>
            </form>
          </ion-card-content>
        </ion-card>
        <ion-button expand="block" fill="outline" routerLink="/debug/live2d">
          ทดสอบโมเดล Live2D
        </ion-button>
        <ion-button
          expand="block"
          fill="outline"
          color="medium"
          (click)="signOut()"
        >
          ออกจากระบบ
        </ion-button>
      </main>
    </ion-content>
  `,
})
export class ProfileSettingsPageComponent {
  private readonly auth = inject(AuthService);
  private readonly profiles = inject(ProfileApiService);
  private readonly router = inject(Router);
  readonly busy = signal(false);
  readonly error = signal("");
  readonly saved = signal(false);
  email = this.auth.user()?.email ?? "";
  displayName = "";
  timezone = "Asia/Bangkok";
  locale = "th-TH";

  constructor() {
    void this.load();
  }

  async save(): Promise<void> {
    this.error.set("");
    this.saved.set(false);
    this.busy.set(true);
    try {
      const updated = await this.profiles.update({
        display_name: this.displayName.trim() || null,
        timezone: this.timezone.trim(),
        locale: this.locale.trim(),
      });
      this.applyProfile(updated);
      this.saved.set(true);
    } catch (cause) {
      this.error.set(
        cause instanceof Error ? cause.message : "บันทึกโปรไฟล์ไม่สำเร็จ",
      );
    } finally {
      this.busy.set(false);
    }
  }

  async signOut(): Promise<void> {
    this.profiles.clear();
    try {
      await this.auth.signOut();
    } catch {
      // The local session is cleared even when the Auth server cannot be reached.
    }
    await this.router.navigateByUrl("/login", { replaceUrl: true });
  }

  private async load(): Promise<void> {
    this.error.set("");
    try {
      this.applyProfile(await this.profiles.load());
      this.email = this.auth.user()?.email ?? "";
    } catch (cause) {
      this.error.set(
        cause instanceof Error ? cause.message : "โหลดโปรไฟล์ไม่สำเร็จ",
      );
    }
  }

  private applyProfile(profile: Profile): void {
    this.displayName = profile.display_name ?? "";
    this.timezone = profile.timezone;
    this.locale = profile.locale;
  }
}
