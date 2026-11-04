import { Component, inject, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { RouterLink } from "@angular/router";
import { Capacitor } from "@capacitor/core";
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
  IonToggle,
  IonToolbar,
} from "@ionic/angular";
import type { Profile } from "@secretary/contracts";

import { AudioQueueService } from "../audio/audio-queue.service";
import { DeviceSpeechService } from "../audio/device-speech.service";
import { AuthService } from "../core/auth.service";
import { ProfileApiService } from "../core/profile-api.service";
import { ReminderApiService } from "../core/reminder-api.service";
import { RUNTIME_CONFIG } from "../core/runtime-config";
import {
  formatInstant,
  instantToZonedInput,
  zonedDateTimeToIso,
} from "../calendar/calendar-time";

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
    IonToggle,
    IonToolbar,
  ],
  template: `
    <ion-header>
      <ion-toolbar><ion-title>ตั้งค่าบัญชี</ion-title></ion-toolbar>
    </ion-header>
    <ion-content>
      <main class="settings-page">
        <h1 class="page-heading">ตั้งค่า</h1>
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
        <ion-card>
          <ion-card-header
            ><ion-card-title>การเตือนในแอป</ion-card-title></ion-card-header
          >
          <ion-card-content>
            <p class="auth-help">
              แอปมือถือที่อนุญาตการแจ้งเตือนจะตั้งเตือนแบบในเครื่อง
              เว็บยังตรวจรายการเฉพาะเมื่อเปิดแอป
              และชื่อเตือนจะไม่แสดงบนหน้าจอล็อก
            </p>
            <form (ngSubmit)="createReminder()">
              <ion-item>
                <ion-label position="stacked">ข้อความเตือน</ion-label>
                <ion-input
                  [(ngModel)]="reminderTitle"
                  name="reminderTitle"
                  maxlength="240"
                  required
                />
              </ion-item>
              <ion-item>
                <ion-label position="stacked">
                  วันและเวลาตามเขตเวลา {{ timezone }}
                </ion-label>
                <ion-input
                  [(ngModel)]="reminderAtLocal"
                  name="reminderAtLocal"
                  type="datetime-local"
                  required
                />
              </ion-item>
              @if (reminderError()) {
                <ion-note
                  color="danger"
                  class="auth-message"
                  aria-live="polite"
                  >{{ reminderError() }}</ion-note
                >
              }
              @if (reminderSaved()) {
                <ion-note
                  color="success"
                  class="auth-message"
                  aria-live="polite"
                  >ตั้งการเตือนแล้ว</ion-note
                >
              }
              @if (reminderApi.notificationMessage()) {
                <ion-note class="auth-message" aria-live="polite">
                  {{ reminderApi.notificationMessage() }}
                </ion-note>
              }
              <ion-button
                expand="block"
                type="submit"
                [disabled]="reminderBusy()"
              >
                {{ reminderBusy() ? "กำลังบันทึก…" : "เพิ่มการเตือน" }}
              </ion-button>
            </form>
            @if (reminderApi.loading()) {
              <p aria-live="polite">กำลังโหลดการเตือน…</p>
            }
            @if (reminderApi.reminders().length > 0) {
              <h3>รายการที่ตั้งไว้</h3>
              @for (reminder of reminderApi.reminders(); track reminder.id) {
                <ion-item>
                  <ion-label>
                    <h3>{{ reminder.title }}</h3>
                    <p>{{ formatReminder(reminder.remind_at) }}</p>
                  </ion-label>
                  <ion-button
                    slot="end"
                    fill="clear"
                    color="danger"
                    [disabled]="reminderBusy()"
                    (click)="cancelReminder(reminder.id)"
                    >ยกเลิก</ion-button
                  >
                </ion-item>
              }
            } @else if (!reminderApi.loading()) {
              <p>ยังไม่มีการเตือนที่รอดำเนินการ</p>
            }
          </ion-card-content>
        </ion-card>
        <ion-card>
          <ion-card-header
            ><ion-card-title>เสียงพูดบนเครื่อง</ion-card-title></ion-card-header
          >
          <ion-card-content>
            <p class="auth-help">
              ให้เครื่องนี้อ่านคำตอบของเลขาออกเสียงเอง
              ไม่ส่งข้อความไปสร้างเสียงที่เซิร์ฟเวอร์ ตั้งค่าเฉพาะอุปกรณ์นี้
            </p>
            @if (deviceSpeech.supported) {
              <ion-item>
                <ion-toggle
                  [checked]="deviceSpeech.enabled()"
                  (ionChange)="setDeviceSpeech($event.detail.checked)"
                  >อ่านคำตอบออกเสียง</ion-toggle
                >
              </ion-item>
              @if (deviceSpeech.enabled()) {
                @if (thaiVoice() === false) {
                  <ion-note color="warning" class="auth-message" role="status">
                    ไม่พบเสียงภาษาไทยในเครื่องนี้ เสียงอาจอ่านไม่ถูกต้อง
                  </ion-note>
                  @if (isNative) {
                    <ion-button
                      expand="block"
                      fill="outline"
                      (click)="installVoice()"
                    >
                      ติดตั้งเสียงภาษาไทย
                    </ion-button>
                  }
                }
                <ion-button expand="block" fill="outline" (click)="testVoice()">
                  ทดสอบเสียง
                </ion-button>
              }
            } @else {
              <ion-note color="medium" class="auth-message">
                เบราว์เซอร์นี้ไม่รองรับการอ่านออกเสียง
              </ion-note>
            }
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
  readonly runtime = inject(RUNTIME_CONFIG);
  private readonly profiles = inject(ProfileApiService);
  readonly reminderApi = inject(ReminderApiService);
  readonly deviceSpeech = inject(DeviceSpeechService);
  private readonly audioQueue = inject(AudioQueueService);
  readonly isNative = Capacitor.isNativePlatform();
  readonly thaiVoice = signal<boolean | null>(null);
  private readonly router = inject(Router);
  readonly busy = signal(false);
  readonly error = signal("");
  readonly saved = signal(false);
  readonly reminderBusy = signal(false);
  readonly reminderError = signal("");
  readonly reminderSaved = signal(false);
  email = this.auth.user()?.email ?? "";
  displayName = "";
  timezone = "Asia/Bangkok";
  locale = "th-TH";
  reminderTitle = "";
  reminderAtLocal = "";

  constructor() {
    void this.load();
    void this.loadReminders();
    if (this.deviceSpeech.enabled()) void this.checkThaiVoice();
  }

  setDeviceSpeech(enabled: boolean): void {
    if (!enabled) this.audioQueue.interrupt();
    this.deviceSpeech.setEnabled(enabled);
    if (enabled) void this.checkThaiVoice();
  }

  testVoice(): void {
    this.audioQueue.interrupt();
    this.audioQueue.enqueue({
      id: `device_test_${Date.now()}`,
      url: "",
      deviceText: "สวัสดีครับ นี่คือเสียงพูดจากเครื่องของคุณ",
    });
  }

  async installVoice(): Promise<void> {
    await this.deviceSpeech.openVoiceInstall().catch(() => undefined);
  }

  private async checkThaiVoice(): Promise<void> {
    this.thaiVoice.set(await this.deviceSpeech.hasThaiVoice());
  }

  async createReminder(): Promise<void> {
    this.reminderError.set("");
    this.reminderSaved.set(false);
    this.reminderBusy.set(true);
    try {
      const remindAt = zonedDateTimeToIso(this.reminderAtLocal, this.timezone);
      await this.reminderApi.create({
        title: this.reminderTitle,
        remind_at: remindAt,
      });
      this.reminderTitle = "";
      this.reminderSaved.set(true);
      await this.loadReminders();
    } catch (cause) {
      this.reminderError.set(
        cause instanceof Error ? cause.message : "ตั้งการเตือนไม่สำเร็จ",
      );
    } finally {
      this.reminderBusy.set(false);
    }
  }

  async cancelReminder(id: string): Promise<void> {
    this.reminderError.set("");
    this.reminderBusy.set(true);
    try {
      await this.reminderApi.cancel(id);
      await this.loadReminders();
    } catch (cause) {
      this.reminderError.set(
        cause instanceof Error ? cause.message : "ยกเลิกการเตือนไม่สำเร็จ",
      );
    } finally {
      this.reminderBusy.set(false);
    }
  }

  formatReminder(value: string): string {
    return formatInstant(value, this.timezone, {
      dateStyle: "medium",
      timeStyle: "short",
    });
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
    this.reminderApi.clear();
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
      if (!this.reminderAtLocal) this.setDefaultReminderTime();
    } catch (cause) {
      if (
        cause instanceof Error &&
        cause.message === "Profile was not found."
      ) {
        // A new System may not have a profile row until the
        // Owner saves these defaults. Keep the editable form usable; PATCH
        // creates the row through the System API's owner-scoped upsert.
        this.email = this.auth.user()?.email ?? "";
        if (!this.reminderAtLocal) this.setDefaultReminderTime();
        return;
      }
      this.error.set(
        cause instanceof Error ? cause.message : "โหลดโปรไฟล์ไม่สำเร็จ",
      );
    }
  }

  private async loadReminders(): Promise<void> {
    this.reminderError.set("");
    try {
      await this.reminderApi.load("pending");
    } catch (cause) {
      this.reminderError.set(
        cause instanceof Error ? cause.message : "โหลดการเตือนไม่สำเร็จ",
      );
    }
  }

  private setDefaultReminderTime(): void {
    this.reminderAtLocal = instantToZonedInput(
      new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      this.timezone,
    );
  }

  private applyProfile(profile: Profile): void {
    this.displayName = profile.display_name ?? "";
    this.timezone = profile.timezone;
    this.locale = profile.locale;
  }
}
