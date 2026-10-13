import { Component, DestroyRef, inject } from "@angular/core";
import {
  IonButton,
  IonLabel,
  IonRouterOutlet,
  IonTabBar,
  IonTabButton,
  IonTabs,
} from "@ionic/angular";
import { ReminderApiService } from "../core/reminder-api.service";
import { SystemConnectivityService } from "../core/system-connectivity.service";
import { RUNTIME_CONFIG } from "../core/runtime-config";

@Component({
  selector: "app-tabs-shell",
  standalone: true,
  imports: [
    IonButton,
    IonLabel,
    IonRouterOutlet,
    IonTabBar,
    IonTabButton,
    IonTabs,
  ],
  template: `
    @if (connectivity.state() === "offline") {
      <section class="connectivity-banner" role="status" aria-live="polite">
        ออฟไลน์ — คำขอที่ทำไม่สำเร็จจะไม่ถูกพักคิวไว้ในเครื่อง
      </section>
    } @else if (connectivity.state() === "api-unreachable") {
      <section class="connectivity-banner" role="status" aria-live="polite">
        ติดต่อ API ของระบบไม่ได้ — ตรวจเครือข่ายส่วนตัวหรือสถานะ PC
      </section>
    } @else if (connectivity.state() === "pairing-required") {
      <section class="connectivity-banner" role="status" aria-live="polite">
        เว็บนี้ยังไม่ได้จับคู่กับเครื่องหลัก —
        ไปที่ตั้งค่าเพื่อจับคู่อุปกรณ์ก่อน
      </section>
    }
    @if (reminders.due().length > 0) {
      <section class="due-reminders" role="alert" aria-live="polite">
        @for (reminder of reminders.due().slice(0, 3); track reminder.id) {
          <div class="due-reminder">
            <span>ถึงเวลา: {{ reminder.title }}</span>
            <ion-button
              size="small"
              fill="clear"
              (click)="acknowledge(reminder.id)"
              >รับทราบ</ion-button
            >
          </div>
        }
        @if (reminders.due().length > 3) {
          <small>และอีก {{ reminders.due().length - 3 }} รายการ</small>
        }
      </section>
    }
    <ion-tabs>
      <ion-router-outlet></ion-router-outlet>
      <ion-tab-bar slot="bottom" aria-label="เมนูหลัก">
        <ion-tab-button tab="home" href="/home">
          <ion-label>หน้าแรก</ion-label>
        </ion-tab-button>
        <ion-tab-button tab="chat" href="/chat">
          <ion-label>แชต</ion-label>
        </ion-tab-button>
        <ion-tab-button tab="tasks" href="/tasks">
          <ion-label>งาน</ion-label>
        </ion-tab-button>
        <ion-tab-button tab="calendar" href="/calendar">
          <ion-label>ปฏิทิน</ion-label>
        </ion-tab-button>
        <ion-tab-button tab="notes" href="/notes">
          <ion-label>บันทึก</ion-label>
        </ion-tab-button>
        @if (config.systemDataBackend === "local") {
          <ion-tab-button tab="memory" href="/memory">
            <ion-label>ความจำ</ion-label>
          </ion-tab-button>
        }
        @if (
          config.systemFileStorageEnabled &&
          config.systemDataBackend === "local"
        ) {
          <ion-tab-button tab="files" href="/files">
            <ion-label>ไฟล์</ion-label>
          </ion-tab-button>
        }
        <ion-tab-button tab="settings" href="/settings">
          <ion-label>ตั้งค่า</ion-label>
        </ion-tab-button>
      </ion-tab-bar>
    </ion-tabs>
  `,
  styles: [
    `
      .due-reminders {
        position: fixed;
        z-index: 1000;
        top: calc(env(safe-area-inset-top) + 52px);
        left: 12px;
        right: 12px;
        padding: 8px 12px;
        border-radius: 12px;
        background: var(--ion-color-warning);
        color: var(--ion-color-warning-contrast);
        box-shadow: 0 4px 18px #0003;
      }
      .due-reminder {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .due-reminder span {
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .connectivity-banner {
        position: fixed;
        z-index: 1001;
        top: calc(env(safe-area-inset-top) + 8px);
        left: 12px;
        right: 12px;
        padding: 10px 14px;
        border-radius: 12px;
        background: var(--ion-color-danger);
        color: var(--ion-color-danger-contrast);
        box-shadow: 0 4px 18px #0003;
      }
    `,
  ],
})
export class TabsShellComponent {
  readonly reminders = inject(ReminderApiService);
  readonly connectivity = inject(SystemConnectivityService);
  readonly config = inject(RUNTIME_CONFIG);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    void this.reminders.refreshDue();
    void this.connectivity.check();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void this.reminders.refreshDue();
        void this.connectivity.check();
      }
    }, 60_000);
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void this.reminders.refreshDue();
        void this.connectivity.check();
      }
    };
    const onNetworkChange = () => void this.connectivity.check();
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("online", onNetworkChange);
    window.addEventListener("offline", onNetworkChange);
    this.destroyRef.onDestroy(() => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("online", onNetworkChange);
      window.removeEventListener("offline", onNetworkChange);
    });
  }

  async acknowledge(id: string): Promise<void> {
    try {
      await this.reminders.markFired(id);
    } catch {
      // Keep the reminder visible so the user can retry acknowledgement.
    }
  }
}
