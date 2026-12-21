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
import { SparksIconComponent } from "../ui/sparks-icon.component";
import { SparksIllustrationComponent } from "../ui/sparks-illustration.component";
import {
  ChatApiService,
  type RetainedConversationTombstone,
} from "../core/chat-api.service";
import { DeviceSessionService } from "../core/device-session.service";
import { ProfileApiService } from "../core/profile-api.service";
import { ReminderApiService } from "../core/reminder-api.service";
import { ReminderNotificationsService } from "../core/reminder-notifications.service";
import { RUNTIME_CONFIG } from "../core/runtime-config";
import { canShowBusinessSettings } from "../core/local-settings-policy.mjs";
import {
  formatInstant,
  instantToZonedInput,
  zonedDateTimeToIso,
} from "../calendar/calendar-time";

@Component({
  selector: "app-profile-settings-page",
  standalone: true,
  imports: [
    SparksIllustrationComponent,
    SparksIconComponent,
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
        <div class="mobile-settings-heading">
          <app-sparks-illustration name="settings" [size]="80" />
          <h1>ตั้งค่า</h1>
        </div>
        @if (
          canShowBusinessSettings(
            runtime.systemDataBackend,
            deviceSessions.ready(),
            deviceSessions.paired()
          )
        ) {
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
                  <app-sparks-icon name="memory/save" />
                  {{ busy() ? "กำลังบันทึก…" : "บันทึกโปรไฟล์" }}
                </ion-button>
              </form>
            </ion-card-content>
          </ion-card>
        }
        <ion-card>
          <ion-card-header
            ><ion-card-title
              >อุปกรณ์ที่จับคู่กับเครื่องหลัก</ion-card-title
            ></ion-card-header
          >
          <ion-card-content>
            <p class="auth-help">
              ใช้รหัสครั้งเดียวที่สร้างบนเครื่องหลัก รหัสหมดอายุใน 10 นาที
              และใช้ได้ครั้งเดียว
            </p>
            @if (!deviceSessions.ready()) {
              <p aria-live="polite">กำลังตรวจสอบ session ของอุปกรณ์…</p>
            } @else if (deviceSessions.paired()) {
              <p>อุปกรณ์นี้จับคู่แล้ว และแชตกับการเตือนจะใช้ session นี้</p>
              <p class="auth-help">
                @if (deviceSessions.usesNativeSecureStorage) {
                  เก็บ token ใน secure storage ของระบบปฏิบัติการ
                } @else {
                  เก็บ session ใน sessionStorage ของแท็บนี้ เพื่อให้ reload
                  แล้วต่ออายุได้; เมื่อปิดแท็บจะจับคู่ใหม่
                }
              </p>
              @if (deviceSessions.activeSessions().length > 0) {
                <h3>เซสชันที่ยังใช้งาน</h3>
                @for (
                  session of deviceSessions.activeSessions();
                  track session.sessionId
                ) {
                  <ion-item>
                    <ion-label>
                      <h3>
                        {{ session.current ? "อุปกรณ์นี้" : "อุปกรณ์อื่น" }}
                      </h3>
                      <p>Device ID: {{ session.deviceId }}</p>
                      <p>
                        ใช้งานล่าสุด:
                        {{
                          formatDeviceSessionTime(
                            session.lastRefreshedAt ?? session.createdAt
                          )
                        }}
                      </p>
                    </ion-label>
                    @if (!session.current) {
                      <ion-button
                        slot="end"
                        fill="outline"
                        color="danger"
                        [disabled]="revokingSessionId() !== null"
                        (click)="revokeOtherDevice(session.sessionId)"
                        >เพิกถอน</ion-button
                      >
                    }
                  </ion-item>
                }
              }
              <ion-button
                expand="block"
                fill="outline"
                color="medium"
                [disabled]="pairingBusy()"
                (click)="unpairDevice()"
                ><app-sparks-icon
                  name="system/unpair"
                />ยกเลิกการจับคู่</ion-button
              >
            } @else {
              <p class="auth-help">
                @if (deviceSessions.usesNativeSecureStorage) {
                  token จะเก็บใน secure storage ของอุปกรณ์นี้
                } @else {
                  เว็บเก็บ device-session token ใน sessionStorage ของแท็บนี้
                  และไม่เก็บลง localStorage
                }
              </p>
              <ion-button
                expand="block"
                fill="outline"
                [disabled]="pairingBusy() || !deviceSessions.ready()"
                (click)="pairCurrentOwner()"
                ><app-sparks-icon
                  name="system/paired-device"
                />จับคู่ด้วยบัญชีเจ้าของที่เข้าสู่ระบบ</ion-button
              >
              <form (ngSubmit)="pairDevice()">
                <ion-item>
                  <ion-label position="stacked">รหัสจับคู่ 6 หลัก</ion-label>
                  <ion-input
                    [(ngModel)]="pairingCode"
                    name="pairingCode"
                    type="password"
                    inputmode="numeric"
                    autocomplete="one-time-code"
                    maxlength="6"
                    required
                  />
                </ion-item>
                <ion-button
                  expand="block"
                  type="submit"
                  [disabled]="pairingBusy() || !deviceSessions.ready()"
                  >{{
                    pairingBusy() ? "กำลังจับคู่…" : "จับคู่อุปกรณ์"
                  }}</ion-button
                >
              </form>
            }
            @if (pairingError()) {
              <ion-note color="danger" class="auth-message" aria-live="polite">
                {{ pairingError() }}
              </ion-note>
            }
            @if (pairingSaved()) {
              <ion-note color="success" class="auth-message" aria-live="polite">
                {{ pairingSaved() }}
              </ion-note>
            }
          </ion-card-content>
        </ion-card>
        @if (deviceSessions.ready() && deviceSessions.paired()) {
          <ion-card>
            <ion-card-header
              ><ion-card-title
                >ประวัติ tombstone สำหรับกู้คืน</ion-card-title
              ></ion-card-header
            >
            <ion-card-content>
              <p class="auth-help">
                รายการนี้เก็บเฉพาะรหัสสนทนาและเวลา ระบบจะเก็บ tombstone
                จนกว่าคุณจะหมุนเวียน backup เก่าทั้งหมดและสั่งลบด้วยตนเอง
              </p>
              <ion-button
                expand="block"
                fill="outline"
                [disabled]="recoveryTombstonesLoading()"
                (click)="loadRecoveryTombstones()"
              >
                {{
                  recoveryTombstonesLoading()
                    ? "กำลังโหลด…"
                    : "โหลดรายการ tombstone"
                }}
              </ion-button>
              @if (recoveryTombstonesError()) {
                <ion-note
                  color="danger"
                  class="auth-message"
                  aria-live="polite"
                >
                  {{ recoveryTombstonesError() }}
                </ion-note>
              }
              @if (recoveryTombstonesNotice()) {
                <ion-note
                  color="success"
                  class="auth-message"
                  aria-live="polite"
                >
                  {{ recoveryTombstonesNotice() }}
                </ion-note>
              }
              @if (
                recoveryTombstonesLoaded() && recoveryTombstones().length === 0
              ) {
                <p>ไม่มี tombstone ที่ต้องจัดการ</p>
              }
              @for (
                tombstone of recoveryTombstones();
                track tombstone.tombstoneId
              ) {
                <ion-item>
                  <ion-label>
                    <h3>Conversation ID: {{ tombstone.conversationId }}</h3>
                    <p>
                      สร้างเมื่อ
                      {{ formatDeviceSessionTime(tombstone.createdAt) }}
                    </p>
                    <p>
                      {{
                        tombstone.appliedAt
                          ? "นำไปใช้กับ recovery แล้ว " +
                            formatDeviceSessionTime(tombstone.appliedAt)
                          : "รอการ replay กับ recovery ครั้งถัดไป"
                      }}
                    </p>
                    @if (tombstone.appliedAt) {
                      <label>
                        <input
                          type="checkbox"
                          [checked]="
                            releaseConfirmationId() === tombstone.conversationId
                          "
                          (change)="
                            setReleaseConfirmation(
                              tombstone.conversationId,
                              $event
                            )
                          "
                        />
                        ฉันลบหรือหมุนเวียน backup เก่าทั้งหมดแล้ว
                      </label>
                    }
                  </ion-label>
                  @if (tombstone.appliedAt) {
                    <ion-button
                      slot="end"
                      fill="outline"
                      color="danger"
                      [disabled]="
                        releaseConfirmationId() !== tombstone.conversationId ||
                        releasingTombstoneId() !== null
                      "
                      (click)="
                        releaseRecoveryTombstone(tombstone.conversationId)
                      "
                    >
                      {{
                        releasingTombstoneId() === tombstone.conversationId
                          ? "กำลังลบ…"
                          : "ยืนยันและลบ"
                      }}
                    </ion-button>
                  }
                </ion-item>
              }
            </ion-card-content>
          </ion-card>
        }
        @if (
          canShowBusinessSettings(
            runtime.systemDataBackend,
            deviceSessions.ready(),
            deviceSessions.paired()
          )
        ) {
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
                @if (nativeReminders.supportsNativeNotifications) {
                  <ion-button fill="outline" (click)="enableExactReminders()"
                    >อนุญาตปลุกและเตือนตรงเวลา</ion-button
                  >
                  @if (nativeReminders.precisionWarning()) {
                    <p role="status">
                      ยังไม่ได้อนุญาตปลุกและเตือน การแจ้งเตือนอาจล่าช้า
                    </p>
                  }
                }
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
          <ion-button expand="block" fill="outline" routerLink="/debug/live2d">
            ทดสอบโมเดล Live2D
          </ion-button>
        }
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
  readonly canShowBusinessSettings = canShowBusinessSettings;
  private readonly profiles = inject(ProfileApiService);
  private readonly chat = inject(ChatApiService);
  readonly deviceSessions = inject(DeviceSessionService);
  readonly reminderApi = inject(ReminderApiService);
  readonly nativeReminders = inject(ReminderNotificationsService);

  async enableExactReminders(): Promise<void> {
    try {
      await this.nativeReminders.enableExactAlarms();
      await this.reminderApi.load("pending");
    } catch {
      this.reminderError.set(
        "เปิดสิทธิ์ปลุกและเตือนไม่สำเร็จ กรุณาลองอีกครั้ง",
      );
    }
  }
  private readonly router = inject(Router);
  readonly busy = signal(false);
  readonly error = signal("");
  readonly saved = signal(false);
  readonly reminderBusy = signal(false);
  readonly reminderError = signal("");
  readonly reminderSaved = signal(false);
  readonly pairingBusy = signal(false);
  readonly pairingError = signal("");
  readonly pairingSaved = signal("");
  readonly revokingSessionId = signal<string | null>(null);
  readonly recoveryTombstones = signal<RetainedConversationTombstone[]>([]);
  readonly recoveryTombstonesLoading = signal(false);
  readonly recoveryTombstonesLoaded = signal(false);
  readonly recoveryTombstonesError = signal("");
  readonly recoveryTombstonesNotice = signal("");
  readonly releaseConfirmationId = signal<string | null>(null);
  readonly releasingTombstoneId = signal<string | null>(null);
  email = this.auth.user()?.email ?? "";
  displayName = "";
  timezone = "Asia/Bangkok";
  locale = "th-TH";
  reminderTitle = "";
  reminderAtLocal = "";
  pairingCode = "";

  constructor() {
    void this.deviceSessions
      .initialize()
      .then(() => {
        if (!this.deviceSessions.paired()) return undefined;
        void this.load();
        void this.loadReminders();
        void this.loadRecoveryTombstones();
        return this.deviceSessions.loadActiveSessions();
      })
      .catch((cause: unknown) => {
        this.pairingError.set(
          cause instanceof Error ? cause.message : "โหลดรายการอุปกรณ์ไม่สำเร็จ",
        );
      });
  }

  async pairDevice(): Promise<void> {
    this.pairingBusy.set(true);
    this.pairingError.set("");
    this.pairingSaved.set("");
    try {
      await this.deviceSessions.pair(this.pairingCode);
      await this.deviceSessions.loadActiveSessions();
      this.pairingCode = "";
      this.pairingSaved.set("จับคู่อุปกรณ์แล้ว");
      await Promise.all([
        this.load(),
        this.loadReminders(),
        this.loadRecoveryTombstones(),
      ]);
    } catch (cause) {
      this.pairingError.set(
        cause instanceof Error ? cause.message : "จับคู่อุปกรณ์ไม่สำเร็จ",
      );
    } finally {
      this.pairingBusy.set(false);
    }
  }

  async pairCurrentOwner(): Promise<void> {
    this.pairingBusy.set(true);
    this.pairingError.set("");
    this.pairingSaved.set("");
    try {
      await this.deviceSessions.pairCurrentOwner();
      await this.deviceSessions.loadActiveSessions();
      this.pairingSaved.set("จับคู่บัญชีเจ้าของกับเครื่องหลักแล้ว");
      await Promise.all([
        this.load(),
        this.loadReminders(),
        this.loadRecoveryTombstones(),
      ]);
    } catch (cause) {
      this.pairingError.set(
        cause instanceof Error ? cause.message : "จับคู่อุปกรณ์ไม่สำเร็จ",
      );
    } finally {
      this.pairingBusy.set(false);
    }
  }
  async unpairDevice(): Promise<void> {
    this.pairingBusy.set(true);
    this.pairingError.set("");
    this.pairingSaved.set("");
    try {
      await this.deviceSessions.unpair();
      this.pairingSaved.set("ยกเลิกการจับคู่และล้าง token บนอุปกรณ์แล้ว");
      this.reminderApi.clear();
      this.recoveryTombstones.set([]);
      this.recoveryTombstonesLoaded.set(false);
      this.releaseConfirmationId.set(null);
    } catch (cause) {
      this.pairingError.set(
        cause instanceof Error ? cause.message : "ยกเลิกการจับคู่ไม่สำเร็จ",
      );
      this.reminderApi.clear();
    } finally {
      this.pairingBusy.set(false);
    }
  }

  async revokeOtherDevice(sessionId: string): Promise<void> {
    this.revokingSessionId.set(sessionId);
    this.pairingError.set("");
    this.pairingSaved.set("");
    try {
      await this.deviceSessions.revokeOtherSession(sessionId);
      this.pairingSaved.set("เพิกถอนเซสชันของอุปกรณ์แล้ว");
    } catch (cause) {
      this.pairingError.set(
        cause instanceof Error ? cause.message : "เพิกถอนอุปกรณ์ไม่สำเร็จ",
      );
    } finally {
      this.revokingSessionId.set(null);
    }
  }

  formatDeviceSessionTime(value: string): string {
    return formatInstant(value, this.timezone, {
      dateStyle: "medium",
      timeStyle: "short",
    });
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

  setReleaseConfirmation(conversationId: string, event: Event): void {
    const checked = (event.target as HTMLInputElement | null)?.checked === true;
    this.releaseConfirmationId.set(checked ? conversationId : null);
  }

  async loadRecoveryTombstones(): Promise<void> {
    this.recoveryTombstonesLoading.set(true);
    this.recoveryTombstonesError.set("");
    this.recoveryTombstonesNotice.set("");
    try {
      this.recoveryTombstones.set(
        await this.chat.listRetainedConversationTombstones(),
      );
      this.recoveryTombstonesLoaded.set(true);
      this.releaseConfirmationId.set(null);
    } catch (cause) {
      this.recoveryTombstonesError.set(
        cause instanceof Error
          ? cause.message
          : "โหลดรายการ tombstone ไม่สำเร็จ",
      );
    } finally {
      this.recoveryTombstonesLoading.set(false);
    }
  }

  async releaseRecoveryTombstone(conversationId: string): Promise<void> {
    if (this.releaseConfirmationId() !== conversationId) return;
    this.releasingTombstoneId.set(conversationId);
    this.recoveryTombstonesError.set("");
    this.recoveryTombstonesNotice.set("");
    try {
      await this.chat.releaseConversationTombstoneAfterBackupRetirement(
        conversationId,
        true,
      );
      this.releaseConfirmationId.set(null);
      await this.loadRecoveryTombstones();
      this.recoveryTombstonesNotice.set("ลบ tombstone แล้ว");
    } catch (cause) {
      this.recoveryTombstonesError.set(
        cause instanceof Error ? cause.message : "ลบ tombstone ไม่สำเร็จ",
      );
    } finally {
      this.releasingTombstoneId.set(null);
    }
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
      await this.deviceSessions.unpair();
    } catch {
      await this.deviceSessions.clearLocal();
    }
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
        // A newly paired local System may not have a profile row until the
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
